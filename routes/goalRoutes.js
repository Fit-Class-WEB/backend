const express = require('express');
const { pool } = require('../config/db');
const { id, found } = require('../utils/validation');

const router = express.Router();
router.get('/', async (req, res) => {
  const { rows } = await pool.query('SELECT * FROM fitness_goals ORDER BY goal_id');
  res.json(rows);
});
router.get('/:id', async (req, res) => {
  res.json(found(await pool.query('SELECT * FROM fitness_goals WHERE goal_id = $1', [id(req.params.id)]), 'Fitness goal'));
});
module.exports = router;
