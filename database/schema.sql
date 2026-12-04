BEGIN;

CREATE TABLE IF NOT EXISTS users (
    user_id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    CHECK (email = LOWER(email))
);

CREATE TABLE IF NOT EXISTS fitness_goals (
    goal_id SERIAL PRIMARY KEY,
    goal_name VARCHAR(50) UNIQUE NOT NULL,
    daily_calorie_target INTEGER NOT NULL CHECK (daily_calorie_target > 0),
    protein_percent INTEGER NOT NULL CHECK (protein_percent BETWEEN 0 AND 100),
    carbs_percent INTEGER NOT NULL CHECK (carbs_percent BETWEEN 0 AND 100),
    fat_percent INTEGER NOT NULL CHECK (fat_percent BETWEEN 0 AND 100),
    description TEXT NOT NULL,
    CHECK (protein_percent + carbs_percent + fat_percent = 100)
);

CREATE TABLE IF NOT EXISTS user_profiles (
    user_id INTEGER PRIMARY KEY REFERENCES users(user_id) ON DELETE CASCADE,
    age INTEGER NOT NULL CHECK (age >= 18),
    height DECIMAL(6,2) NOT NULL CHECK (height > 0),
    weight DECIMAL(6,2) NOT NULL CHECK (weight > 0),
    target_weight DECIMAL(6,2) NOT NULL CHECK (target_weight > 0),
    goal_id INTEGER NOT NULL REFERENCES fitness_goals(goal_id),
    workout_frequency INTEGER NOT NULL CHECK (workout_frequency BETWEEN 1 AND 7),
    experience_level VARCHAR(20) NOT NULL CHECK (experience_level IN ('Beginner', 'Intermediate', 'Advanced'))
);

CREATE TABLE IF NOT EXISTS muscle_groups (
    muscle_id SERIAL PRIMARY KEY,
    muscle_name VARCHAR(50) UNIQUE NOT NULL
);

CREATE TABLE IF NOT EXISTS exercises (
    exercise_id SERIAL PRIMARY KEY,
    muscle_id INTEGER NOT NULL REFERENCES muscle_groups(muscle_id),
    name VARCHAR(100) UNIQUE NOT NULL,
    level VARCHAR(20) NOT NULL CHECK (level IN ('Beginner', 'Intermediate', 'Advanced')),
    description TEXT NOT NULL,
    exercise_type VARCHAR(20) NOT NULL CHECK (exercise_type IN ('Reps', 'Timed'))
);

CREATE TABLE IF NOT EXISTS workout_plans (
    plan_id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    plan_name VARCHAR(100) NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS workout_days (
    day_id SERIAL PRIMARY KEY,
    plan_id INTEGER NOT NULL REFERENCES workout_plans(plan_id) ON DELETE CASCADE,
    day_of_week INTEGER NOT NULL CHECK (day_of_week BETWEEN 1 AND 7),
    workout_name VARCHAR(100) NOT NULL,
    UNIQUE (plan_id, day_of_week)
);

CREATE TABLE IF NOT EXISTS workout_exercises (
    day_id INTEGER REFERENCES workout_days(day_id) ON DELETE CASCADE,
    exercise_id INTEGER REFERENCES exercises(exercise_id),
    sets INTEGER NOT NULL CHECK (sets > 0),
    reps INTEGER CHECK (reps > 0),
    duration_seconds INTEGER CHECK (duration_seconds > 0),
    rest_time INTEGER NOT NULL CHECK (rest_time >= 0),
    PRIMARY KEY (day_id, exercise_id),
    CHECK ((reps IS NULL) <> (duration_seconds IS NULL))
);

CREATE TABLE IF NOT EXISTS meals (
    meal_id SERIAL PRIMARY KEY,
    goal_id INTEGER NOT NULL REFERENCES fitness_goals(goal_id),
    meal_type VARCHAR(20) NOT NULL CHECK (meal_type IN ('Breakfast', 'Lunch', 'Dinner', 'Snack')),
    name VARCHAR(150) NOT NULL,
    description TEXT NOT NULL,
    calories DECIMAL(8,2) NOT NULL CHECK (calories >= 0),
    protein_g DECIMAL(8,2) NOT NULL CHECK (protein_g >= 0),
    carbs_g DECIMAL(8,2) NOT NULL CHECK (carbs_g >= 0),
    fat_g DECIMAL(8,2) NOT NULL CHECK (fat_g >= 0),
    UNIQUE (goal_id, meal_type, name)
);

CREATE TABLE IF NOT EXISTS meal_plans (
    meal_plan_id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    goal_id INTEGER NOT NULL REFERENCES fitness_goals(goal_id),
    plan_name VARCHAR(100) NOT NULL,
    daily_calorie_target INTEGER NOT NULL CHECK (daily_calorie_target > 0),
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS meal_plan_items (
    item_id SERIAL PRIMARY KEY,
    meal_plan_id INTEGER NOT NULL REFERENCES meal_plans(meal_plan_id) ON DELETE CASCADE,
    meal_id INTEGER NOT NULL REFERENCES meals(meal_id),
    day_of_week INTEGER NOT NULL CHECK (day_of_week BETWEEN 1 AND 7),
    servings DECIMAL(5,2) NOT NULL DEFAULT 1 CHECK (servings > 0)
);

CREATE INDEX IF NOT EXISTS workout_plans_user_idx ON workout_plans (user_id);
CREATE INDEX IF NOT EXISTS meal_plans_user_idx ON meal_plans (user_id);
CREATE INDEX IF NOT EXISTS meal_plan_items_plan_idx ON meal_plan_items (meal_plan_id, day_of_week);

COMMIT;
