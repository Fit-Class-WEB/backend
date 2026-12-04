-- 1. List all exercises with their muscle groups.
SELECT e.exercise_id, e.name, mg.muscle_name, e.level, e.exercise_type
FROM exercises e
INNER JOIN muscle_groups mg ON e.muscle_id = mg.muscle_id
ORDER BY e.name;

-- 2. Find exercises that target the chest.
SELECT e.name, e.description
FROM exercises e INNER JOIN muscle_groups mg ON e.muscle_id = mg.muscle_id
WHERE mg.muscle_name = 'Chest'
ORDER BY e.name;

-- 3. Find exercises that a beginner can use.
SELECT name, level FROM exercises WHERE level = 'Beginner' ORDER BY name;

-- 4. Count exercises by group, including groups with zero exercises.
SELECT mg.muscle_name, COUNT(e.exercise_id) AS exercise_count
FROM muscle_groups mg LEFT JOIN exercises e ON e.muscle_id = mg.muscle_id
GROUP BY mg.muscle_id
ORDER BY mg.muscle_name;

-- 5. Find meals for the Weight Gain goal using a subquery.
SELECT name, meal_type, calories FROM meals
WHERE goal_id = (SELECT goal_id FROM fitness_goals WHERE goal_name = 'Weight Gain')
ORDER BY meal_type, name;

-- 6. Find breakfasts and their calories per serving.
SELECT name, calories FROM meals WHERE meal_type = 'Breakfast' ORDER BY calories;

-- 7. Find average calories for goals that have meals recorded.
SELECT g.goal_name, ROUND(AVG(m.calories), 2) AS average_calories
FROM fitness_goals g LEFT JOIN meals m ON m.goal_id = g.goal_id
GROUP BY g.goal_id HAVING COUNT(m.meal_id) > 0
ORDER BY g.goal_name;

-- For examples 8–15, the ID 1 represents a saved record from your database.
-- 8. List user 1's workout plans, newest first.
SELECT plan_id, plan_name, created_at FROM workout_plans
WHERE user_id = 1 ORDER BY created_at DESC;

-- 9. Show the prescription for each exercise in workout day 1.
SELECT e.name, we.sets, we.reps, we.duration_seconds, we.rest_time
FROM workout_exercises we INNER JOIN exercises e ON we.exercise_id = e.exercise_id
WHERE we.day_id = 1 ORDER BY e.name;

-- 10. List user 1's saved meal plans and their calorie targets.
SELECT p.plan_name, g.goal_name, p.daily_calorie_target
FROM meal_plans p INNER JOIN fitness_goals g ON g.goal_id = p.goal_id
WHERE p.user_id = 1 ORDER BY p.created_at DESC;

-- 11. Calculate calories per day for meal plan 1, adjusted for servings.
SELECT i.day_of_week, SUM(m.calories * i.servings) AS total_calories
FROM meal_plan_items i INNER JOIN meals m ON m.meal_id = i.meal_id
WHERE i.meal_plan_id = 1 GROUP BY i.day_of_week ORDER BY i.day_of_week;

-- 12. Calculate protein, carbohydrate, and fat grams per day for meal plan 1.
SELECT i.day_of_week,
       SUM(m.protein_g * i.servings) AS total_protein,
       SUM(m.carbs_g * i.servings) AS total_carbs,
       SUM(m.fat_g * i.servings) AS total_fat
FROM meal_plan_items i INNER JOIN meals m ON m.meal_id = i.meal_id
WHERE i.meal_plan_id = 1 GROUP BY i.day_of_week ORDER BY i.day_of_week;

-- 13. Count exercise entries across all days of workout plan 1.
SELECT p.plan_name, COUNT(we.exercise_id) AS exercise_entries
FROM workout_plans p LEFT JOIN workout_days wd ON wd.plan_id = p.plan_id
LEFT JOIN workout_exercises we ON we.day_id = wd.day_id
WHERE p.plan_id = 1 GROUP BY p.plan_id;

-- The mutation examples roll back so running this file will not alter saved plans.
BEGIN;

-- 14. Update sets and reps for a repetition-based exercise in a day.
UPDATE workout_exercises SET sets = 3, reps = 10
WHERE day_id = 1 AND exercise_id = 1 AND reps IS NOT NULL;

-- 15. Change meal plan item 1 to one and a half servings.
UPDATE meal_plan_items SET servings = 1.50 WHERE item_id = 1;

-- Create and delete a sample workout plan for the first existing account.
INSERT INTO workout_plans (user_id, plan_name)
SELECT user_id, 'SQL demonstration plan' FROM users ORDER BY user_id LIMIT 1;
DELETE FROM workout_plans
WHERE plan_id = (SELECT MAX(plan_id) FROM workout_plans WHERE plan_name = 'SQL demonstration plan');

ROLLBACK;
