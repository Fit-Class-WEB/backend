const express = require('express');
const { pool, transaction } = require('../config/db');
const { getProfile } = require('./profileRoutes');
const { generateWorkout, suitableExercises, recommendations, targets } = require('../utils/workoutGenerator');
const { id, found, fail, number, requiredText } = require('../utils/validation');

const plans = express.Router();
const exercises = express.Router();

async function workoutList(db, userId) {
  const { rows } = await db.query(
    'SELECT * FROM workout_plans WHERE user_id = $1 ORDER BY created_at DESC, plan_id DESC', [userId]);
  return rows;
}

async function workoutDetail(db, userId, planId) {
  // One joined query keeps each response consistent during concurrent edits.
  const result = await db.query(`
    SELECT wp.*, wd.day_id, wd.day_of_week, wd.workout_name, we.sets, we.reps, we.duration_seconds,
      we.rest_time, e.exercise_id, e.name, e.level, e.description, e.exercise_type, mg.muscle_name AS muscle_group
    FROM workout_plans wp LEFT JOIN workout_days wd ON wd.plan_id = wp.plan_id
    LEFT JOIN workout_exercises we ON we.day_id = wd.day_id LEFT JOIN exercises e ON e.exercise_id = we.exercise_id
    LEFT JOIN muscle_groups mg ON mg.muscle_id = e.muscle_id
    WHERE wp.plan_id = $1 AND wp.user_id = $2 ORDER BY wd.day_of_week, e.name`, [planId, userId]);
  const { plan_id, plan_name, created_at } = found(result, 'Workout plan');
  const days = {};
  for (const row of result.rows) {
    const { day_id, day_of_week, workout_name, exercise_id, name, level, description, exercise_type,
      muscle_group, sets, reps, duration_seconds, rest_time } = row;
    if (!day_id) continue;
    days[day_of_week] ||= { day_id, day_of_week, workout_name, muscle_groups: targets[workout_name] || [], exercises: [] };
    if (exercise_id) days[day_of_week].exercises.push({
      exercise_id, name, level, description, exercise_type, muscle_group, sets, reps, duration_seconds, rest_time,
    });
  }
  return { plan_id, plan_name, created_at, days: Object.values(days) };
}

async function requireProfile(db, userId) {
  const profile = await getProfile(db, userId);
  if (!profile) fail(409, 'Complete your profile first.');
  return profile;
}

async function createWorkout(req, res) {
  const userId = req.user.user_id;
  const planId = req.params.id ? id(req.params.id) : null;
  const plan = await transaction(async client => {
    const profile = await requireProfile(client, userId);
    let targetId = planId;
    if (planId) {
      found(await client.query('SELECT plan_id FROM workout_plans WHERE plan_id = $1 AND user_id = $2 FOR UPDATE',
        [planId, userId]), 'Workout plan');
      await client.query('DELETE FROM workout_days WHERE plan_id = $1', [planId]);
    } else {
      const name = requiredText(req.body?.plan_name ?? `${profile.goal_name} Workout`, 'Plan name', 100);
      const { rows: [saved] } = await client.query(
        'INSERT INTO workout_plans (user_id, plan_name) VALUES ($1, $2) RETURNING plan_id', [userId, name]);
      targetId = saved.plan_id;
    }
    await generateWorkout(client, targetId, profile);
    return workoutDetail(client, userId, targetId);
  });
  res.status(planId ? 200 : 201).json(plan);
}

plans.post('/generate', createWorkout);
plans.post('/:id/regenerate', createWorkout);
plans.get('/', async (req, res) => res.json(await workoutList(pool, req.user.user_id)));
plans.get('/:id', async (req, res) => res.json(await workoutDetail(pool, req.user.user_id, id(req.params.id))));
plans.put('/:id', async (req, res) => {
  const name = requiredText(req.body?.plan_name, 'Plan name', 100);
  res.json(found(await pool.query(`
    UPDATE workout_plans SET plan_name = $1 WHERE plan_id = $2 AND user_id = $3 RETURNING *`,
  [name, id(req.params.id), req.user.user_id]), 'Workout plan'));
});
plans.delete('/:id', async (req, res) => {
  found(await pool.query('DELETE FROM workout_plans WHERE plan_id = $1 AND user_id = $2 RETURNING plan_id',
    [id(req.params.id), req.user.user_id]), 'Workout plan');
  res.sendStatus(204);
});

async function ownedDay(db, dayId, userId, lock = false) {
  return found(await db.query(`
    SELECT wd.* FROM workout_days wd JOIN workout_plans wp ON wp.plan_id = wd.plan_id
    WHERE wd.day_id = $1 AND wp.user_id = $2 ${lock ? 'FOR UPDATE OF wp' : ''}`, [dayId, userId]), 'Workout day');
}

exercises.get('/options/:dayId', async (req, res) => {
  const day = await ownedDay(pool, id(req.params.dayId), req.user.user_id);
  const profile = await requireProfile(pool, req.user.user_id);
  const options = await suitableExercises(pool, day.workout_name, profile.experience_level);
  res.json(options.sort((first, second) => first.name.localeCompare(second.name)));
});

async function saveExercise(req, res) {
  const editing = req.method === 'PUT';
  const data = req.body || {};
  const dayId = id(editing ? req.params.dayId : data.day_id);
  const oldId = editing ? id(req.params.exerciseId) : null;
  const exerciseId = id(data.exercise_id ?? oldId);

  const saved = await transaction(async client => {
    const userId = req.user.user_id;
    const day = await ownedDay(client, dayId, userId, true);
    let old;
    if (editing) {
      old = found(await client.query('SELECT * FROM workout_exercises WHERE day_id = $1 AND exercise_id = $2',
        [dayId, oldId]), 'Workout exercise');
    }
    const exercise = found(await client.query('SELECT * FROM exercises WHERE exercise_id = $1', [exerciseId]), 'Exercise');
    let defaults = old;
    if (oldId !== exerciseId) {
      const profile = await requireProfile(client, userId);
      const options = await suitableExercises(client, day.workout_name, profile.experience_level);
      if (!options.some(option => option.exercise_id === exerciseId)) fail(400, 'Choose an exercise suited to this day and your experience.');
      defaults = recommendations(exercise, profile.experience_level, profile.goal_name, day.workout_name === 'Active Recovery');
      const duplicate = await client.query('SELECT 1 FROM workout_exercises WHERE day_id = $1 AND exercise_id = $2', [dayId, exerciseId]);
      if (duplicate.rowCount) fail(409, 'This exercise is already scheduled for this day.');
    }

    const timed = exercise.exercise_type === 'Timed';
    if (timed && data.reps != null || !timed && data.duration_seconds != null) fail(400, 'Use repetitions or duration according to the exercise type.');
    const values = [dayId, exerciseId,
      number(data.sets ?? defaults.sets, 'Sets', 1, 100),
      timed ? null : number(data.reps ?? defaults.reps, 'Repetitions', 1, 1000),
      timed ? number(data.duration_seconds ?? defaults.duration_seconds, 'Duration in seconds', 1, 86400) : null,
      number(data.rest_time ?? defaults.rest_time, 'Rest in seconds', 0, 86400)];

    const result = editing
      ? await client.query(`UPDATE workout_exercises SET exercise_id = $2, sets = $3, reps = $4, duration_seconds = $5,
          rest_time = $6 WHERE day_id = $1 AND exercise_id = $7 RETURNING *`, [...values, oldId])
      : await client.query(`INSERT INTO workout_exercises (day_id, exercise_id, sets, reps, duration_seconds, rest_time)
          VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`, values);
    return found(result, 'Workout exercise');
  });
  res.status(editing ? 200 : 201).json(saved);
}

exercises.post('/', saveExercise);
exercises.put('/:dayId/:exerciseId', saveExercise);
exercises.delete('/:dayId/:exerciseId', async (req, res) => {
  const dayId = id(req.params.dayId);
  const exerciseId = id(req.params.exerciseId);
  await transaction(async client => {
    await ownedDay(client, dayId, req.user.user_id, true);
    found(await client.query('DELETE FROM workout_exercises WHERE day_id = $1 AND exercise_id = $2 RETURNING exercise_id',
      [dayId, exerciseId]), 'Workout exercise');
  });
  res.sendStatus(204);
});

module.exports = { plans, exercises, workoutList, workoutDetail };
