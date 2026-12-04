const express = require('express');
const { pool, transaction } = require('../config/db');
const { getProfile } = require('./profileRoutes');
const { generateMeals, macroTargets } = require('../utils/mealGenerator');
const { id, found, fail, number, requiredText, mealTypes } = require('../utils/validation');

const plans = express.Router();
const items = express.Router();

async function mealPlanList(db, userId) {
  const { rows } = await db.query(`
    SELECT p.*, g.goal_name FROM meal_plans p JOIN fitness_goals g ON g.goal_id = p.goal_id
    WHERE p.user_id = $1 ORDER BY p.created_at DESC, p.meal_plan_id DESC`, [userId]);
  return rows;
}

async function mealPlanDetail(db, userId, planId) {
  const result = await db.query(`
    SELECT p.meal_plan_id, p.goal_id, p.plan_name, p.daily_calorie_target, p.created_at,
      g.goal_name, g.protein_percent, g.carbs_percent, g.fat_percent,
      i.item_id, i.day_of_week, i.servings, m.meal_id, m.meal_type, m.name, m.description,
      m.calories, m.protein_g, m.carbs_g, m.fat_g,
      SUM(m.calories * i.servings) OVER day AS total_calories,
      SUM(m.protein_g * i.servings) OVER day AS total_protein,
      SUM(m.carbs_g * i.servings) OVER day AS total_carbs,
      SUM(m.fat_g * i.servings) OVER day AS total_fat
    FROM meal_plans p JOIN fitness_goals g ON g.goal_id = p.goal_id
    LEFT JOIN meal_plan_items i ON i.meal_plan_id = p.meal_plan_id
    LEFT JOIN meals m ON m.meal_id = i.meal_id
    WHERE p.meal_plan_id = $1 AND p.user_id = $2
    WINDOW day AS (PARTITION BY i.day_of_week)
    ORDER BY i.day_of_week, ARRAY_POSITION(ARRAY['Breakfast', 'Lunch', 'Dinner', 'Snack'], m.meal_type::text), i.item_id`,
  [planId, userId]);
  const plan = found(result, 'Meal plan');
  const days = Array.from({ length: 7 }, (_, index) => ({
    day_of_week: index + 1, meals: [], totals: { calories: 0, protein: 0, carbs: 0, fat: 0 },
  }));

  for (const row of result.rows) {
    if (!row.item_id) continue;
    const { item_id, meal_id, meal_type, name, description, servings, calories, protein_g, carbs_g, fat_g,
      total_calories, total_protein, total_carbs, total_fat } = row;
    const day = days[row.day_of_week - 1];
    day.meals.push({ item_id, meal_id, meal_type, name, description, servings, calories, protein_g, carbs_g, fat_g });
    day.totals = { calories: Number(total_calories), protein: Number(total_protein), carbs: Number(total_carbs), fat: Number(total_fat) };
  }
  return {
    meal_plan_id: planId, plan_name: plan.plan_name, goal_id: plan.goal_id, goal_name: plan.goal_name,
    daily_calorie_target: plan.daily_calorie_target, created_at: plan.created_at,
    targets: macroTargets(plan.daily_calorie_target, plan), days,
  };
}

async function generate(req, res) {
  const userId = req.user.user_id;
  const planId = req.params.id ? id(req.params.id) : null;
  const result = await transaction(async client => {
    let plan;
    if (planId) {
      plan = found(await client.query('SELECT * FROM meal_plans WHERE meal_plan_id = $1 AND user_id = $2 FOR UPDATE',
        [planId, userId]), 'Meal plan');
      if (req.body?.daily_calorie_target !== undefined) {
        const calories = number(req.body.daily_calorie_target, 'Calorie target', 1, 2147483647);
        await client.query('UPDATE meal_plans SET daily_calorie_target = $1 WHERE meal_plan_id = $2', [calories, planId]);
        plan.daily_calorie_target = calories;
      }
      await client.query('DELETE FROM meal_plan_items WHERE meal_plan_id = $1', [planId]);
    } else {
      const profile = await getProfile(client, userId);
      if (!profile) fail(409, 'Complete your profile first.');
      const calories = number(req.body?.daily_calorie_target ?? profile.daily_calorie_target, 'Calorie target', 1, 2147483647);
      const name = requiredText(req.body?.plan_name ?? `${profile.goal_name} Meals`, 'Plan name', 100);
      plan = found(await client.query(`
        INSERT INTO meal_plans (user_id, goal_id, plan_name, daily_calorie_target)
        VALUES ($1, $2, $3, $4) RETURNING *`, [userId, profile.goal_id, name, calories]), 'Meal plan');
    }
    await generateMeals(client, plan);
    return mealPlanDetail(client, userId, plan.meal_plan_id);
  });
  res.status(planId ? 200 : 201).json(result);
}

plans.post('/generate', generate);
plans.post('/:id/regenerate', generate);
plans.get('/', async (req, res) => res.json(await mealPlanList(pool, req.user.user_id)));
plans.get('/:id', async (req, res) => res.json(await mealPlanDetail(pool, req.user.user_id, id(req.params.id))));
plans.put('/:id', async (req, res) => {
  const name = requiredText(req.body?.plan_name, 'Plan name', 100);
  res.json(found(await pool.query(`
    UPDATE meal_plans SET plan_name = $1 WHERE meal_plan_id = $2 AND user_id = $3 RETURNING *`,
  [name, id(req.params.id), req.user.user_id]), 'Meal plan'));
});
plans.delete('/:id', async (req, res) => {
  found(await pool.query('DELETE FROM meal_plans WHERE meal_plan_id = $1 AND user_id = $2 RETURNING meal_plan_id',
    [id(req.params.id), req.user.user_id]), 'Meal plan');
  res.sendStatus(204);
});

async function ownedItem(db, itemId, userId) {
  const plan = found(await db.query(`
    SELECT p.meal_plan_id, p.goal_id FROM meal_plan_items i JOIN meal_plans p ON p.meal_plan_id = i.meal_plan_id
    WHERE i.item_id = $1 AND p.user_id = $2 FOR UPDATE OF p`,
  [itemId, userId]), 'Meal plan item');
  // Read the item after locking its plan so concurrent edits see saved servings.
  const item = found(await db.query(`
    SELECT i.*, m.meal_type FROM meal_plan_items i JOIN meals m ON m.meal_id = i.meal_id
    WHERE i.item_id = $1 AND i.meal_plan_id = $2`, [itemId, plan.meal_plan_id]), 'Meal plan item');
  return { ...item, goal_id: plan.goal_id };
}

items.get('/options/:planId', async (req, res) => {
  const mealType = String(req.query.mealType || '');
  if (mealType && !mealTypes.includes(mealType)) fail(400, 'Select a meal type.');
  const plan = found(await pool.query('SELECT goal_id FROM meal_plans WHERE meal_plan_id = $1 AND user_id = $2',
    [id(req.params.planId), req.user.user_id]), 'Meal plan');
  const { rows } = await pool.query(
    "SELECT * FROM meals WHERE goal_id = $1 AND ($2 = '' OR meal_type = $2) ORDER BY name", [plan.goal_id, mealType]);
  res.json(rows);
});

async function saveItem(req, res) {
  const data = req.body || {};
  const itemId = req.method === 'PUT' ? id(req.params.id) : null;
  const saved = await transaction(async client => {
    const current = itemId && await ownedItem(client, itemId, req.user.user_id);
    const plan = current || found(await client.query(`
      SELECT meal_plan_id, goal_id FROM meal_plans WHERE meal_plan_id = $1 AND user_id = $2 FOR UPDATE`,
    [id(data.meal_plan_id), req.user.user_id]), 'Meal plan');
    const meal = found(await client.query('SELECT meal_id, goal_id, meal_type FROM meals WHERE meal_id = $1',
      [id(data.meal_id ?? current?.meal_id)]), 'Meal');
    if (meal.goal_id !== plan.goal_id) fail(400, 'Choose a meal for this plan’s fitness goal.');
    if (current && meal.meal_type !== current.meal_type) fail(400, 'Choose a replacement for the same meal type.');
    const servings = number(data.servings ?? current?.servings ?? 1, 'Servings', 0.01, 999.99, false);
    if (Number(servings.toFixed(2)) !== servings) fail(400, 'Use at most two decimal places for servings.');

    const result = current
      ? await client.query('UPDATE meal_plan_items SET meal_id = $1, servings = $2 WHERE item_id = $3 RETURNING *',
        [meal.meal_id, servings, itemId])
      : await client.query(`INSERT INTO meal_plan_items (meal_plan_id, meal_id, day_of_week, servings)
          VALUES ($1, $2, $3, $4) RETURNING *`,
        [plan.meal_plan_id, meal.meal_id, number(data.day_of_week, 'Day', 1, 7), servings]);
    return found(result, 'Meal plan item');
  });
  res.status(itemId ? 200 : 201).json(saved);
}

items.post('/', saveItem);
items.put('/:id', saveItem);
items.delete('/:id', async (req, res) => {
  const itemId = id(req.params.id);
  await transaction(async client => {
    await ownedItem(client, itemId, req.user.user_id);
    found(await client.query('DELETE FROM meal_plan_items WHERE item_id = $1 RETURNING item_id', [itemId]), 'Meal plan item');
  });
  res.sendStatus(204);
});

module.exports = { plans, items, mealPlanList, mealPlanDetail };
