const express = require('express');
const { pool } = require('../config/db');
const { id, found } = require('../utils/validation');

const router = express.Router();
const mealQuery = 'SELECT m.*, g.goal_name FROM meals m JOIN fitness_goals g ON g.goal_id = m.goal_id';

router.get('/', async (req, res) => {
  const { search, goal, mealType } = req.query;
  const { rows } = await pool.query(`${mealQuery}
    WHERE ($1 = '' OR STRPOS(LOWER(m.name || ' ' || m.description), LOWER($1)) > 0)
      AND ($2 = '' OR g.goal_name = $2) AND ($3 = '' OR m.meal_type = $3)
    ORDER BY m.name`, [String(search || '').trim(), String(goal || ''), String(mealType || '')]);
  res.json(rows);
});

router.get('/:id', async (req, res) => {
  res.json(found(await pool.query(`${mealQuery} WHERE m.meal_id = $1`, [id(req.params.id)]), 'Meal'));
});

module.exports = router;
