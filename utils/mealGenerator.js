const { mealTypes, fail } = require('./validation');

function macroTargets(calories, goal) {
  return {
    calories,
    protein: calories * goal.protein_percent / 100 / 4,
    carbs: calories * goal.carbs_percent / 100 / 4,
    fat: calories * goal.fat_percent / 100 / 9,
  };
}

async function generateMeals(db, plan) {
  const { rows } = await db.query('SELECT * FROM meals WHERE goal_id = $1 ORDER BY RANDOM()', [plan.goal_id]);
  const options = mealTypes.map(type => rows.filter(meal => meal.meal_type === type));
  if (options.some(group => group.length < 3)) fail(409, 'This goal needs three meals per meal type. Check the meal seed.');

  for (let day = 0; day < 7; day++) {
    // Rotate every slot and offset a different slot after each three-day cycle.
    const selected = options.map((group, index) => group[
      (day + (index === 1 ? Math.floor(day / 3) : 0) + (index === 2 && day === 6 ? 1 : 0)) % group.length
    ]);
    const caloriesAtOneServing = selected.reduce((total, meal) => total + Number(meal.calories), 0);
    const ideal = caloriesAtOneServing > 0 ? plan.daily_calorie_target / caloriesAtOneServing : 1;
    const servings = Math.max(0.5, Math.min(2, Math.round(ideal * 4) / 4));
    for (const meal of selected) {
      await db.query(`
        INSERT INTO meal_plan_items (meal_plan_id, meal_id, day_of_week, servings) VALUES ($1, $2, $3, $4)`,
      [plan.meal_plan_id, meal.meal_id, day + 1, servings]);
    }
  }
}

module.exports = { generateMeals, macroTargets };
