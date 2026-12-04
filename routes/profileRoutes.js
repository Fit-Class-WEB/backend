const express = require('express');
const { pool, transaction } = require('../config/db');
const { levels, fail, found, number, id, requiredText } = require('../utils/validation');

const router = express.Router();
const profileQuery = `
  SELECT p.*, g.goal_name, g.daily_calorie_target, g.protein_percent, g.carbs_percent, g.fat_percent
  FROM user_profiles p JOIN fitness_goals g ON g.goal_id = p.goal_id
  WHERE p.user_id = $1`;

async function getProfile(db, userId) {
  const { rows } = await db.query(profileQuery, [userId]);
  return rows[0] || null;
}

async function saveProfile(req, res) {
  const data = req.body || {};
  if (!levels.includes(data.experience_level)) fail(400, 'Choose an experience level.');
  if (!['metric', 'imperial'].includes(data.units || 'metric')) fail(400, 'Select metric or imperial units.');
  const imperial = data.units === 'imperial';

  // Round after conversion so PostgreSQL always stores centimeters and kilograms.
  const height = number(data.height, 'Height', 0.01, 9999.99, false) * (imperial ? 2.54 : 1);
  const weightFactor = imperial ? 0.45359237 : 1;
  const weight = number(data.weight, 'Current weight', 0.01, 22046, false) * weightFactor;
  const target = number(data.target_weight, 'Target weight', 0.01, 22046, false) * weightFactor;
  const measurements = [height, weight, target].map(value => Number(value.toFixed(2)));
  measurements.forEach(value => number(value, 'Converted measurement', 0.01, 9999.99, false));
  const userId = req.user.user_id;
  const values = [userId, number(data.age, 'Age', 18, 150), ...measurements, id(data.goal_id),
    number(data.workout_frequency, 'Workout days', 1, 7), data.experience_level];

  const response = await transaction(async client => {
    found(await client.query('SELECT goal_id FROM fitness_goals WHERE goal_id = $1', [values[5]]), 'Fitness goal');
    if (req.method === 'POST') {
      const result = await client.query(`
        INSERT INTO user_profiles (user_id, age, height, weight, target_weight, goal_id, workout_frequency, experience_level)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (user_id) DO NOTHING RETURNING user_id`, values);
      if (!result.rowCount) fail(409, 'A profile already exists.');
    } else {
      found(await client.query(`
        UPDATE user_profiles SET age = $2, height = $3, weight = $4, target_weight = $5,
          goal_id = $6, workout_frequency = $7, experience_level = $8 WHERE user_id = $1 RETURNING user_id`, values), 'Profile');
    }

    let user = req.user;
    if (data.name !== undefined) {
      user = found(await client.query('UPDATE users SET name = $1 WHERE user_id = $2 RETURNING user_id, name, email',
        [requiredText(data.name, 'Full name', 100), userId]), 'Account');
    }
    return { user, profile: await getProfile(client, userId) };
  });
  res.status(req.method === 'POST' ? 201 : 200).json(response);
}

router.get('/', async (req, res) => res.json(await getProfile(pool, req.user.user_id)));
router.post('/', saveProfile);
router.put('/', saveProfile);
router.delete('/', async (req, res) => {
  found(await pool.query('DELETE FROM user_profiles WHERE user_id = $1 RETURNING user_id', [req.user.user_id]), 'Profile');
  res.sendStatus(204);
});

module.exports = { router, getProfile };
