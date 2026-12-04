const express = require('express');
const { pool } = require('../config/db');
const { getProfile } = require('./profileRoutes');
const { workoutList, workoutDetail } = require('./workoutRoutes');
const { mealPlanList, mealPlanDetail } = require('./mealPlanRoutes');
const { id } = require('../utils/validation');

const router = express.Router();
router.get('/', async (req, res) => {
  const userId = req.user.user_id;
  const { workoutId, mealPlanId } = req.query;
  const [profile, workouts, meals] = await Promise.all([
    getProfile(pool, userId), workoutList(pool, userId), mealPlanList(pool, userId),
  ]);
  const chosenWorkout = workoutId ? id(workoutId) : workouts[0]?.plan_id;
  const chosenMeal = mealPlanId ? id(mealPlanId) : meals[0]?.meal_plan_id;
  const [workout, mealPlan] = await Promise.all([
    chosenWorkout ? workoutDetail(pool, userId, chosenWorkout) : null,
    chosenMeal ? mealPlanDetail(pool, userId, chosenMeal) : null,
  ]);
  res.json({ user: req.user, profile, workouts, meals, workout, mealPlan });
});
module.exports = router;
