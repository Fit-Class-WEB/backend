const express = require('express');
const cors = require('cors');
const { pool } = require('./config/db');
const authenticate = require('./middleware/authMiddleware');
const authRoutes = require('./routes/authRoutes');
const { router: profileRoutes } = require('./routes/profileRoutes');
const goalRoutes = require('./routes/goalRoutes');
const { router: exerciseRoutes } = require('./routes/exerciseRoutes');
const { plans: workoutRoutes, exercises: workoutExerciseRoutes } = require('./routes/workoutRoutes');
const mealRoutes = require('./routes/mealRoutes');
const { plans: mealPlanRoutes, items: mealPlanItemRoutes } = require('./routes/mealPlanRoutes');
const dashboardRoutes = require('./routes/dashboardRoutes');

const app = express();
const frontendOrigins = [process.env.FRONTEND_URL || 'http://localhost:5173'];
if (process.env.RENDER_EXTERNAL_HOSTNAME === 'fitclassbackend.onrender.com') {
  frontendOrigins.push('https://frontend-ecru-nine-50.vercel.app');
}
app.disable('x-powered-by');
app.use(cors({ origin: frontendOrigins }));
app.use(express.json({ limit: '32kb' }));

app.get('/', (req, res) => res.send('FitClass Backend is running!'));
app.use('/api/auth', authRoutes);
app.use('/api/profile', authenticate, profileRoutes);
app.use('/api/fitness-goals', goalRoutes);
app.get('/api/muscle-groups', async (req, res) => {
  const { rows } = await pool.query('SELECT * FROM muscle_groups ORDER BY muscle_name');
  res.json(rows);
});
app.use('/api/exercises', exerciseRoutes);
app.use('/api/workouts', authenticate, workoutRoutes);
app.use('/api/workout-exercises', authenticate, workoutExerciseRoutes);
app.use('/api/meals', mealRoutes);
app.use('/api/meal-plans', authenticate, mealPlanRoutes);
app.use('/api/meal-plan-items', authenticate, mealPlanItemRoutes);
app.use('/api/dashboard', authenticate, dashboardRoutes);

app.use((req, res) => res.status(404).json({ message: 'Endpoint not found.' }));
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error.type === 'entity.parse.failed') return res.status(400).json({ message: 'Request body must be valid JSON.' });
  if (error.type === 'entity.too.large') return res.status(413).json({ message: 'Request body is too large.' });
  if (error.status) return res.status(error.status).json({ message: error.message });
  if (error.code === '23503') return res.status(409).json({ message: 'A related record is missing.' });
  if (error.code === '23505') return res.status(409).json({ message: 'This record already exists.' });
  if (error.code === '23514') return res.status(400).json({ message: 'A value is outside the allowed range.' });
  console.error(error);
  res.status(500).json({ message: 'FitClass could not complete the request. Please try again.' });
});

if (require.main === module) {
  if (!process.env.JWT_SECRET) {
    console.error('Set JWT_SECRET in backend/.env before starting FitClass.');
    process.exitCode = 1;
  } else {
    const port = process.env.PORT || 5000;
    app.listen(port, error => {
      if (error) {
        console.error(`Could not start FitClass on port ${port}: ${error.code || error.message}`);
        process.exitCode = 1;
        return;
      }
      console.log(`FitClass API listening on port ${port}`);
    });
  }
}

module.exports = app;
