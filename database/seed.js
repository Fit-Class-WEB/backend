const fs = require('node:fs/promises');
const path = require('node:path');
const { pool, transaction } = require('../config/db');

const muscleGroups = ['Chest', 'Back', 'Legs', 'Shoulders', 'Arms', 'Core', 'Full Body'];
const mealTypes = ['Breakfast', 'Lunch', 'Dinner', 'Snack'];
const goalNames = ['Weight Loss', 'Weight Gain', 'General Fitness'];

async function readData(name) {
  try {
    return JSON.parse(await fs.readFile(path.join(__dirname, 'data', name + '.json'), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error(`Missing database/data/${name}.json. Add the original dataset and run the seed again.`);
    throw error;
  }
}

function exerciseType(exercise) {
  // Use the original type when supplied. Otherwise recognize common timed movements.
  if (exercise.exercise_type !== undefined) return exercise.exercise_type;
  const timed = /\b(running|jogging|walking|cycling|jump rope|elliptical|hold|wall sit|stretch|yoga)\b/i;
  const plank = /\bplank\b/i.test(exercise.name) && !/jack|tap|reach|up.down|row/i.test(exercise.name);
  return timed.test(exercise.name) || plank ? 'Timed' : 'Reps';
}

async function seed() {
  const [goals, exercises, meals] = await Promise.all([
    readData('fitness_goals'), readData('exercises'), readData('meals'),
  ]);

  if (!Array.isArray(goals) || goals.length !== 3 || goalNames.some(name => !goals.some(goal => goal.goal === name))) {
    throw new Error('The goal dataset must contain the three specified templates.');
  }
  if (!Array.isArray(exercises) || exercises.length !== 70 ||
      muscleGroups.some(group => exercises.filter(row => row.muscle_group === group).length !== 10) ||
      new Set(exercises.map(row => row.name)).size !== 70) {
    throw new Error('The exercise dataset must contain 70 unique exercises, with 10 per muscle group.');
  }
  if (!Array.isArray(meals) || meals.length !== 36 ||
      goalNames.some(goal => mealTypes.some(type =>
        new Set(meals.filter(row => row.goal === goal && row.meal_type === type).map(row => row.name)).size !== 3))) {
    throw new Error('The meal dataset must contain three distinct meals for each goal and meal type.');
  }

  await transaction(async client => {
    const goalIds = {};
    const muscleIds = {};
    for (const goal of goals) {
      const result = await client.query(`
        INSERT INTO fitness_goals (goal_name, daily_calorie_target, protein_percent, carbs_percent, fat_percent, description)
        VALUES ($1, $2, $3, $4, $5, $6)
        ON CONFLICT (goal_name) DO UPDATE SET daily_calorie_target = EXCLUDED.daily_calorie_target,
          protein_percent = EXCLUDED.protein_percent, carbs_percent = EXCLUDED.carbs_percent,
          fat_percent = EXCLUDED.fat_percent, description = EXCLUDED.description
        RETURNING goal_id`, [goal.goal, goal.daily_calorie_target, goal.protein_percent, goal.carbs_percent, goal.fat_percent, goal.description]);
      goalIds[goal.goal] = result.rows[0].goal_id;
    }
    for (const group of muscleGroups) {
      const result = await client.query(`
        INSERT INTO muscle_groups (muscle_name) VALUES ($1)
        ON CONFLICT (muscle_name) DO UPDATE SET muscle_name = EXCLUDED.muscle_name RETURNING muscle_id`, [group]);
      muscleIds[group] = result.rows[0].muscle_id;
    }
    for (const exercise of exercises) {
      await client.query(`
        INSERT INTO exercises (muscle_id, name, level, description, exercise_type) VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (name) DO UPDATE SET muscle_id = EXCLUDED.muscle_id, level = EXCLUDED.level,
          description = EXCLUDED.description, exercise_type = EXCLUDED.exercise_type`,
      [muscleIds[exercise.muscle_group], exercise.name, exercise.level, exercise.description, exerciseType(exercise)]);
    }
    for (const meal of meals) {
      await client.query(`
        INSERT INTO meals (goal_id, meal_type, name, description, calories, protein_g, carbs_g, fat_g)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        ON CONFLICT (goal_id, meal_type, name) DO UPDATE SET description = EXCLUDED.description, calories = EXCLUDED.calories,
          protein_g = EXCLUDED.protein_g, carbs_g = EXCLUDED.carbs_g, fat_g = EXCLUDED.fat_g`,
      [goalIds[meal.goal], meal.meal_type, meal.name, meal.description, meal.calories, meal.protein_g, meal.carbs_g, meal.fat_g]);
    }
  });
  console.log('Imported 3 goals, 7 muscle groups, 70 exercises, and 36 meals.');
}

seed().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
}).finally(() => pool.end());
