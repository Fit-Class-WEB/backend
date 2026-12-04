const { levels, fail } = require('./validation');

const splits = [
  [],
  ['Full Body', 'Rest', 'Rest', 'Rest', 'Rest', 'Rest', 'Rest'],
  ['Upper Body', 'Rest', 'Rest', 'Lower Body', 'Rest', 'Rest', 'Rest'],
  ['Full Body', 'Rest', 'Full Body', 'Rest', 'Full Body', 'Rest', 'Rest'],
  ['Upper Body', 'Lower Body', 'Rest', 'Upper Body', 'Lower Body', 'Rest', 'Rest'],
  ['Chest and Arms', 'Back', 'Legs and Core', 'Rest', 'Shoulders and Arms', 'Full Body', 'Rest'],
  ['Chest and Shoulders', 'Back and Arms', 'Legs and Core', 'Chest and Shoulders', 'Back and Arms', 'Legs and Core', 'Rest'],
  ['Upper Body', 'Lower Body', 'Active Recovery', 'Upper Body', 'Lower Body', 'Full Body', 'Active Recovery'],
];

const targets = {
  'Upper Body': ['Chest', 'Back', 'Shoulders', 'Arms'],
  'Lower Body': ['Legs', 'Core'],
  'Full Body': ['Chest', 'Back', 'Legs', 'Shoulders', 'Core', 'Full Body'],
  'Chest and Arms': ['Chest', 'Arms'],
  Back: ['Back'],
  'Legs and Core': ['Legs', 'Core'],
  'Shoulders and Arms': ['Shoulders', 'Arms'],
  'Chest and Shoulders': ['Chest', 'Shoulders'],
  'Back and Arms': ['Back', 'Arms'],
  'Active Recovery': [],
  Rest: [],
};

const cardio = /running|jog|walking|cycling|jump rope|elliptical|jumping jack|high knee|rowing machine/i;
const compound = /press|squat|deadlift|row|pull.up|push.up|lunge/i;
const light = /walk|stretch|mobility|yoga|bird.dog|dead.bug|cat.cow|glute bridge/i;

async function suitableExercises(db, workoutName, level) {
  if (workoutName === 'Rest') return [];
  const allowedLevels = levels.slice(0, levels.indexOf(level) + 1);
  const recovery = workoutName === 'Active Recovery';
  const { rows } = await db.query(`
    SELECT e.*, mg.muscle_name AS muscle_group
    FROM exercises e JOIN muscle_groups mg ON mg.muscle_id = e.muscle_id
    WHERE e.level = ANY($1::text[]) AND ($2 OR mg.muscle_name = ANY($3::text[]))
    ORDER BY RANDOM()`, [recovery ? ['Beginner'] : allowedLevels, recovery, targets[workoutName] || []]);
  return recovery ? rows.filter(exercise => light.test(exercise.name)) : rows;
}

function recommendations(exercise, level, goal, recovery) {
  const timed = exercise.exercise_type === 'Timed';
  if (recovery) return { sets: 1, reps: timed ? null : 8, duration_seconds: timed ? 30 : null, rest_time: 60 };
  const beginner = level === 'Beginner';
  const weightGain = goal === 'Weight Gain';
  return {
    sets: beginner ? 2 : weightGain ? 4 : 3,
    reps: timed ? null : weightGain ? 8 : 12,
    duration_seconds: timed ? (cardio.test(exercise.name) ? (beginner ? 60 : 120) : (beginner ? 25 : 40)) : null,
    rest_time: weightGain ? (beginner ? 90 : 120) : (beginner ? 60 : 75),
  };
}

async function generateWorkout(db, planId, profile) {
  const split = splits[profile.workout_frequency];
  let trainingNumber = 0;
  for (const [index, workoutName] of split.entries()) {
    const { rows: [day] } = await db.query(`
      INSERT INTO workout_days (plan_id, day_of_week, workout_name) VALUES ($1, $2, $3) RETURNING day_id`,
    [planId, index + 1, workoutName]);
    if (workoutName === 'Rest') continue;

    const recovery = workoutName === 'Active Recovery';
    const candidates = await suitableExercises(db, workoutName, profile.experience_level);
    if (!recovery && candidates.length < 4) fail(409, 'There are too few suitable exercises to generate this workout. Check the exercise seed.');
    if (recovery && !candidates.length) continue;
    if (!recovery) trainingNumber++;
    const preferCardio = profile.goal_name === 'Weight Loss' ||
      (profile.goal_name === 'General Fitness' && (workoutName === 'Full Body' || trainingNumber === 1));
    const priority = exercise => preferCardio && cardio.test(exercise.name) ||
      profile.goal_name === 'Weight Gain' && compound.test(exercise.name);
    const ranked = [...candidates].sort((first, second) => Number(priority(second)) - Number(priority(first)));

    // Cover each target before filling remaining slots, keeping the random order among ties.
    const selected = recovery ? ranked.slice(0, 2) : targets[workoutName]
      .map(group => ranked.find(exercise => exercise.muscle_group === group)).filter(Boolean);
    if (!recovery) {
      // Splits without a full-body day can still add one short cardio exercise.
      if (preferCardio && trainingNumber === 1 && !split.includes('Full Body')) {
        const cardioOptions = await suitableExercises(db, 'Full Body', profile.experience_level);
        const cardioExercise = cardioOptions.find(exercise => cardio.test(exercise.name));
        if (cardioExercise && !selected.some(exercise => exercise.exercise_id === cardioExercise.exercise_id)) selected.push(cardioExercise);
      }
      for (const exercise of ranked) {
        if (selected.length >= 6) break;
        if (!selected.includes(exercise)) selected.push(exercise);
      }
    }
    for (const exercise of selected) {
      const settings = recommendations(exercise, profile.experience_level, profile.goal_name, recovery);
      await db.query(`
        INSERT INTO workout_exercises (day_id, exercise_id, sets, reps, duration_seconds, rest_time)
        VALUES ($1, $2, $3, $4, $5, $6)`,
      [day.day_id, exercise.exercise_id, settings.sets, settings.reps, settings.duration_seconds, settings.rest_time]);
    }
  }
}

module.exports = { generateWorkout, suitableExercises, recommendations, targets };
