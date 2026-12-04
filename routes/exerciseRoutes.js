const express = require('express');
const { pool } = require('../config/db');
const { id, found } = require('../utils/validation');

const router = express.Router();
const exerciseQuery = `
  SELECT e.*, mg.muscle_name AS muscle_group
  FROM exercises e JOIN muscle_groups mg ON mg.muscle_id = e.muscle_id`;

router.get('/', async (req, res) => {
  const { search, muscle, level } = req.query;
  const { rows } = await pool.query(`${exerciseQuery}
    WHERE ($1 = '' OR STRPOS(LOWER(e.name || ' ' || e.description), LOWER($1)) > 0)
      AND ($2 = '' OR mg.muscle_name = $2) AND ($3 = '' OR e.level = $3)
    ORDER BY e.name`, [String(search || '').trim(), String(muscle || ''), String(level || '')]);
  res.json(rows);
});

router.get('/:id', async (req, res) => {
  res.json(found(await pool.query(`${exerciseQuery} WHERE e.exercise_id = $1`, [id(req.params.id)]), 'Exercise'));
});

module.exports = { router, exerciseQuery };
