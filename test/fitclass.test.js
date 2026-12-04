const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { test } = require('node:test');

test('FitClass PostgreSQL and REST API', { skip: process.env.FITCLASS_TEST_DATABASE !== '1' }, async t => {
  const { pool } = require('../config/db');
  if (pool.options.database !== 'fitclass_test') throw new Error('Set DB_NAME=fitclass_test before running integration tests.');
  process.env.JWT_SECRET = randomUUID();
  const app = require('../server');
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const accounts = [];
  t.after(async () => {
    for (const id of accounts) await pool.query('DELETE FROM users WHERE user_id = $1', [id]);
    await new Promise(resolve => server.close(resolve));
    await pool.end();
  });

  async function call(path, { token, method = 'GET', body, status = 200 } = {}) {
    const headers = {};
    if (token) headers.Authorization = 'Bearer ' + token;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(base + path, { method, headers, body: JSON.stringify(body) });
    const data = response.status === 204 ? null : await response.json();
    assert.equal(response.status, status, `${method} ${path}: ${JSON.stringify(data)}`);
    return data;
  }

  async function account(name) {
    const email = randomUUID() + '@example.test';
    const password = 'Course-project-123!';
    const session = await call('/auth/register', { method: 'POST', status: 201,
      body: { name, email, password, confirm_password: password } });
    accounts.push(session.user.user_id);
    return { ...session, email, password };
  }

  const goals = await call('/fitness-goals');
  const groups = await call('/muscle-groups');
  const exercises = await call('/exercises');
  const meals = await call('/meals');

  await t.test('source records, 11 normalized tables and constraints', async () => {
    const { rows: tables } = await pool.query(`
      SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name`);
    assert.deepEqual(tables.map(row => row.table_name), [
      'exercises', 'fitness_goals', 'meal_plan_items', 'meal_plans', 'meals', 'muscle_groups',
      'user_profiles', 'users', 'workout_days', 'workout_exercises', 'workout_plans',
    ]);
    const { rows: constraints } = await pool.query(`
      SELECT constraint_type, COUNT(*)::int AS count FROM information_schema.table_constraints
      WHERE table_schema = 'public' AND constraint_type IN ('PRIMARY KEY', 'FOREIGN KEY') GROUP BY constraint_type`);
    assert.deepEqual(Object.fromEntries(constraints.map(row => [row.constraint_type, row.count])),
      { 'PRIMARY KEY': 11, 'FOREIGN KEY': 12 });
    assert.equal(groups.length, 7);
    assert.equal(exercises.length, 70);
    assert.equal(meals.length, 36);
    assert.equal(goals.length, 3);
    for (const original of require('../database/data/exercises.json')) {
      const row = exercises.find(row => row.name === original.name);
      for (const key of Object.keys(original)) assert.equal(row[key], original[key]);
    }
    for (const original of require('../database/data/meals.json')) {
      const row = meals.find(row => row.name === original.name && row.goal_name === original.goal && row.meal_type === original.meal_type);
      assert.equal(row.description, original.description);
      for (const key of ['calories', 'protein_g', 'carbs_g', 'fat_g']) assert.equal(Number(row[key]), original[key]);
    }
    for (const original of require('../database/data/fitness_goals.json')) {
      const row = goals.find(row => row.goal_name === original.goal);
      for (const key of ['daily_calorie_target', 'protein_percent', 'carbs_percent', 'fat_percent', 'description']) {
        assert.equal(row[key], original[key]);
      }
    }
    const filteredExercises = await call('/exercises?muscle=Chest&level=Beginner&search=PRESS');
    assert.ok(filteredExercises.length > 0);
    assert.ok(filteredExercises.every(row => row.muscle_group === 'Chest' && row.level === 'Beginner'));
    assert.equal((await call('/meals?goal=Weight%20Gain&mealType=Breakfast')).length, 3);
  });

  const owner = await account('FitClass Test Owner');
  const second = await account('FitClass Test Other User');
  const { token } = owner;
  const userId = owner.user.user_id;
  const info = {
    units: 'imperial', age: 24, height: 70, weight: 170, target_weight: 165,
    goal_id: goals[0].goal_id, workout_frequency: 1, experience_level: 'Beginner',
  };

  await t.test('registration, login, access control and profile CRUD', async () => {
    await call('/workouts', { status: 401 });
    await call('/auth/me', { token: 'invalid', status: 401 });
    assert.equal(await call('/profile', { token }), null);
    await call('/auth/register', { method: 'POST', status: 409,
      body: { name: 'Duplicate', email: owner.email.toUpperCase(), password: owner.password, confirm_password: owner.password } });
    await call('/auth/login', { method: 'POST', status: 401, body: { email: owner.email, password: 'Wrong1234!' } });
    const session = await call('/auth/login', { method: 'POST', body: { email: owner.email, password: owner.password } });
    assert.equal((await call('/auth/me', { token: session.token })).user_id, userId);
    const { rows: [stored] } = await pool.query('SELECT password_hash FROM users WHERE user_id = $1', [userId]);
    assert.match(stored.password_hash, /^\$2[ab]\$/);
    assert.equal((await call('/auth/account', { token, method: 'PUT', body: { name: 'New Name' } })).name, 'New Name');
    await call('/profile', { token, method: 'POST', status: 400, body: { ...info, age: 17 } });
    const saved = await call('/profile', { token, method: 'POST', status: 201, body: info });
    assert.equal(Number(saved.profile.height), 177.8);
    assert.equal(Number(saved.profile.weight), 77.11);
    assert.equal(Number(saved.profile.target_weight), 74.84);
    assert.deepEqual(await call('/profile', { token }), saved.profile);
    const changed = await call('/profile', { token, method: 'PUT', body: {
      ...info, name: 'Updated Name', age: 25, goal_id: goals[1].goal_id, workout_frequency: 2,
    } });
    assert.equal(changed.user.name, 'Updated Name');
    assert.equal(changed.profile.age, 25);
    assert.equal(changed.profile.goal_id, goals[1].goal_id);
    assert.equal(changed.profile.workout_frequency, 2);
    assert.equal(await call('/profile', { token: second.token }), null);
    await call('/profile', { token, method: 'DELETE', status: 204 });
    assert.equal(await call('/profile', { token }), null);
    await call('/profile', { token, method: 'POST', status: 201, body: info });
  });

  let workout;
  let mealPlan;
  await t.test('workout schedules for all frequencies and levels, and exercise CRUD', async () => {
    const expected = [
      ['Full Body', 'Rest', 'Rest', 'Rest', 'Rest', 'Rest', 'Rest'],
      ['Upper Body', 'Rest', 'Rest', 'Lower Body', 'Rest', 'Rest', 'Rest'],
      ['Full Body', 'Rest', 'Full Body', 'Rest', 'Full Body', 'Rest', 'Rest'],
      ['Upper Body', 'Lower Body', 'Rest', 'Upper Body', 'Lower Body', 'Rest', 'Rest'],
      ['Chest and Arms', 'Back', 'Legs and Core', 'Rest', 'Shoulders and Arms', 'Full Body', 'Rest'],
      ['Chest and Shoulders', 'Back and Arms', 'Legs and Core', 'Chest and Shoulders', 'Back and Arms', 'Legs and Core', 'Rest'],
      ['Upper Body', 'Lower Body', 'Active Recovery', 'Upper Body', 'Lower Body', 'Full Body', 'Active Recovery'],
    ];
    const levels = ['Beginner', 'Intermediate', 'Advanced'];
    const loss = goals.find(goal => goal.goal_name === 'Weight Loss');
    for (const [levelIndex, experience] of levels.entries()) {
      for (const [index, split] of expected.entries()) {
        await call('/profile', { token, method: 'PUT', body: {
          ...info, goal_id: loss.goal_id, experience_level: experience, workout_frequency: index + 1,
        } });
        const generated = await call('/workouts/generate', { token, method: 'POST', status: 201 });
        assert.deepEqual(generated.days.map(day => day.workout_name), split);
        assert.deepEqual(generated.days.map(day => day.day_of_week), [1, 2, 3, 4, 5, 6, 7]);
        const allExercises = generated.days.flatMap(day => day.exercises);
        assert.ok(allExercises.some(exercise => /Running|Rowing Machine|Jump Rope/.test(exercise.name)));
        for (const day of generated.days) {
          const names = day.exercises.map(exercise => exercise.name);
          assert.equal(new Set(names).size, names.length);
          if (day.workout_name === 'Rest') assert.equal(names.length, 0);
          else if (day.workout_name === 'Active Recovery') {
            assert.ok(names.length > 0 && names.every(name => ['Yoga Sun Salutation', 'Glute Bridge', 'Dead Bug'].includes(name)));
          } else {
            assert.ok(names.length >= 4 && names.length <= 6);
            assert.ok(day.muscle_groups.every(group => day.exercises.some(exercise => exercise.muscle_group === group)));
          }
          for (const exercise of day.exercises) {
            assert.ok(levels.indexOf(exercise.level) <= levelIndex);
            assert.equal(exercise.reps === null, exercise.exercise_type === 'Timed');
            assert.equal(exercise.duration_seconds === null, exercise.exercise_type === 'Reps');
          }
        }
        if (experience === 'Advanced' && index === 0) workout = generated;
        else await call('/workouts/' + generated.plan_id, { token, method: 'DELETE', status: 204 });
      }
    }

    const { day_id: dayId } = workout.days[0];
    const workoutPath = '/workouts/' + workout.plan_id;
    await call(workoutPath, { token: second.token, status: 404 });
    await call(workoutPath, { token: second.token, method: 'PUT', body: { plan_name: 'Other' }, status: 404 });
    await call(workoutPath, { token: second.token, method: 'DELETE', status: 404 });
    await call('/workout-exercises/options/' + dayId, { token: second.token, status: 404 });
    const options = await call('/workout-exercises/options/' + dayId, { token });
    const { exercises: scheduled } = workout.days[0];
    const rep = scheduled.find(exercise => exercise.reps !== null);
    const timed = scheduled.find(exercise => exercise.duration_seconds !== null);
    const unused = options.filter(exercise => !scheduled.some(existing => existing.exercise_id === exercise.exercise_id));
    assert.ok(unused.length >= 2);
    const exercisePath = '/workout-exercises/' + dayId + '/';
    assert.equal((await call(exercisePath + rep.exercise_id, { token, method: 'PUT', body: { sets: 5, reps: 9 } })).reps, 9);
    assert.equal((await call(exercisePath + timed.exercise_id, { token, method: 'PUT', body: { duration_seconds: 45 } })).duration_seconds, 45);
    await call(exercisePath + timed.exercise_id, { token: second.token, method: 'PUT', body: { duration_seconds: 46 }, status: 404 });
    await call('/workout-exercises', { token, method: 'POST', status: 409, body: { day_id: dayId, exercise_id: rep.exercise_id } });
    await call('/workout-exercises', { token, method: 'POST', status: 201, body: { day_id: dayId, exercise_id: unused[0].exercise_id } });
    await call(exercisePath + rep.exercise_id, { token, method: 'PUT', body: { exercise_id: unused[1].exercise_id } });
    await call(exercisePath + unused[0].exercise_id, { token, method: 'DELETE', status: 204 });
    assert.equal((await call(workoutPath, { token, method: 'PUT', body: { plan_name: 'My Workout' } })).plan_name, 'My Workout');
    const detail = await call(workoutPath, { token });
    assert.ok(detail.days[0].exercises.some(exercise => exercise.exercise_id === unused[1].exercise_id));
    assert.equal(detail.days[0].exercises.find(exercise => exercise.exercise_id === timed.exercise_id).duration_seconds, 45);
    const regenerated = await call(workoutPath + '/regenerate', { token, method: 'POST' });
    assert.equal(regenerated.plan_id, workout.plan_id);
    assert.notEqual(regenerated.days[0].day_id, dayId);
    workout = regenerated;
  });

  await t.test('all three meal goals, fractional servings, totals, ownership and CRUD', async () => {
    const types = ['Breakfast', 'Lunch', 'Dinner', 'Snack'];
    for (const goal of goals) {
      await call('/profile', { token, method: 'PUT', body: { ...info, goal_id: goal.goal_id } });
      const target = goal.daily_calorie_target + 200;
      const plan = await call('/meal-plans/generate', { token, method: 'POST', status: 201, body: { daily_calorie_target: target } });
      assert.equal(plan.daily_calorie_target, target);
      assert.deepEqual(plan.targets, {
        calories: target, protein: target * goal.protein_percent / 400,
        carbs: target * goal.carbs_percent / 400, fat: target * goal.fat_percent / 900,
      });
      assert.equal(plan.days.length, 7);
      assert.equal(new Set(plan.days.map(day => day.meals.map(meal => meal.meal_id).join(','))).size, 7);
      for (const day of plan.days) {
        assert.deepEqual(day.meals.map(meal => meal.meal_type), types);
        assert.ok(day.meals.every(meal => meals.some(catalog => catalog.meal_id === meal.meal_id && catalog.goal_id === goal.goal_id)));
        assert.ok(day.meals.every(meal => Number(meal.servings) >= 0.5 && Number(meal.servings) <= 2));
        checkTotals(day);
      }
      if (!mealPlan) mealPlan = plan;
      else await call('/meal-plans/' + plan.meal_plan_id, { token, method: 'DELETE', status: 204 });
    }
    const path = '/meal-plans/' + mealPlan.meal_plan_id;
    const selected = mealPlan.days[0].meals[0];
    const itemPath = '/meal-plan-items/' + selected.item_id;
    await call(path, { token: second.token, status: 404 });
    await call(path, { token: second.token, method: 'DELETE', status: 404 });
    await call(itemPath, { token: second.token, method: 'PUT', body: { servings: 1.5 }, status: 404 });
    await call(itemPath, { token: second.token, method: 'DELETE', status: 404 });
    const breakfast = await call('/meal-plan-items/options/' + mealPlan.meal_plan_id + '?mealType=Breakfast', { token });
    const replacement = breakfast.find(meal => meal.meal_id !== selected.meal_id);
    const otherGoal = meals.find(meal => meal.goal_id !== mealPlan.goal_id);
    await call(itemPath, { token, method: 'PUT', body: { meal_id: otherGoal.meal_id }, status: 400 });
    const wrongType = mealPlan.days[0].meals[1];
    await call(itemPath, { token, method: 'PUT', body: { meal_id: wrongType.meal_id }, status: 400 });
    const edit = await call(itemPath, { token, method: 'PUT', body: { servings: 1.5, meal_id: replacement.meal_id } });
    assert.equal(Number(edit.servings), 1.5);
    const added = await call('/meal-plan-items', { token, method: 'POST', status: 201,
      body: { meal_id: selected.meal_id, meal_plan_id: mealPlan.meal_plan_id, day_of_week: 1, servings: 0.5 } });
    let details = await call(path, { token });
    assert.equal(details.days[0].meals.length, 5);
    assert.equal(details.goal_id, mealPlan.goal_id);
    assert.equal(details.daily_calorie_target, mealPlan.daily_calorie_target);
    checkTotals(details.days[0]);
    await call('/meal-plan-items/' + added.item_id, { token, method: 'DELETE', status: 204 });
    details = await call(path, { token });
    assert.equal(details.days[0].meals.length, 4);
    checkTotals(details.days[0]);
    assert.equal((await call(path, { token, method: 'PUT', body: { plan_name: 'My Meals' } })).plan_name, 'My Meals');
    mealPlan = await call(path + '/regenerate', { token, method: 'POST' });
    assert.equal(mealPlan.plan_name, 'My Meals');
    assert.notEqual(mealPlan.days[0].meals[0].item_id, selected.item_id);
  });

  function checkTotals(day) {
    for (const [sum, column] of Object.entries({ calories: 'calories', protein: 'protein_g', carbs: 'carbs_g', fat: 'fat_g' })) {
      const expected = day.meals.reduce((total, meal) => total + Number(meal[column]) * Number(meal.servings), 0);
      assert.ok(Math.abs(day.totals[sum] - expected) < 0.0001);
    }
  }

  await t.test('failed generation rolls back new and existing plans', async () => {
    // These temporary test-only constraints reject day 2 after day 1 has been written.
    // Remember the original records so the regeneration check can detect partial deletes.
    await pool.query('ALTER TABLE workout_days ADD CONSTRAINT test_reject_workout_day CHECK (day_of_week <> 2) NOT VALID');
    await pool.query('ALTER TABLE meal_plan_items ADD CONSTRAINT test_reject_meal_day CHECK (day_of_week <> 2) NOT VALID');
    try {
      const workoutPath = '/workouts/' + workout.plan_id;
      const mealPath = '/meal-plans/' + mealPlan.meal_plan_id;
      await call('/workouts/generate', { token, method: 'POST', status: 400 });
      await call('/meal-plans/generate', { token, method: 'POST', status: 400 });
      await call(workoutPath + '/regenerate', { token, method: 'POST', status: 400 });
      await call(mealPath + '/regenerate', { token, method: 'POST', status: 400, body: { daily_calorie_target: 1800 } });
      assert.deepEqual(await call(workoutPath, { token }), workout);
      assert.deepEqual(await call(mealPath, { token }), mealPlan);
      assert.equal((await call('/workouts', { token })).length, 1);
      assert.equal((await call('/meal-plans', { token })).length, 1);
    } finally {
      await pool.query('ALTER TABLE workout_days DROP CONSTRAINT test_reject_workout_day');
      await pool.query('ALTER TABLE meal_plan_items DROP CONSTRAINT test_reject_meal_day');
    }
  });

  await t.test('dashboard uses saved plans and account deletion cascades to plan details', async () => {
    const dashboard = await call('/dashboard', { token });
    assert.equal(dashboard.workout.plan_id, workout.plan_id);
    assert.equal(dashboard.mealPlan.meal_plan_id, mealPlan.meal_plan_id);
    assert.equal((await call('/dashboard?workoutId=' + workout.plan_id, { token })).workout.plan_id, workout.plan_id);
    assert.equal((await call('/dashboard?mealPlanId=' + mealPlan.meal_plan_id, { token })).mealPlan.meal_plan_id, mealPlan.meal_plan_id);
    await call('/dashboard?workoutId=' + workout.plan_id, { token: second.token, status: 404 });
    await call('/auth/account', { token, method: 'DELETE', status: 204 });
    await call('/auth/me', { token, status: 401 });
    const { rows: [counts] } = await pool.query(`
      SELECT (SELECT COUNT(*)::int FROM user_profiles WHERE user_id = $1) AS profiles,
        (SELECT COUNT(*)::int FROM workout_plans WHERE plan_id = $2) AS workouts,
        (SELECT COUNT(*)::int FROM workout_days WHERE plan_id = $2) AS days,
        (SELECT COUNT(*)::int FROM workout_exercises WHERE day_id = $3) AS exercises,
        (SELECT COUNT(*)::int FROM meal_plans WHERE meal_plan_id = $4) AS meals,
        (SELECT COUNT(*)::int FROM meal_plan_items WHERE meal_plan_id = $4) AS items`,
    [userId, workout.plan_id, workout.days[0].day_id, mealPlan.meal_plan_id]);
    assert.deepEqual(counts, { profiles: 0, workouts: 0, days: 0, exercises: 0, meals: 0, items: 0 });
  });
});
