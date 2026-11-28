import { getSupabase } from '../lib/supabase';
import type { DailyWorkout } from '../types';

// Fallback to local storage if Supabase is not configured
const getLocalWorkouts = (): DailyWorkout[] => {
  const saved = localStorage.getItem('training_workouts');
  if (saved) {
    try {
      return JSON.parse(saved);
    } catch (e) {
      return [];
    }
  }
  return [];
};

const saveLocalWorkouts = (workouts: DailyWorkout[]) => {
  localStorage.setItem('training_workouts', JSON.stringify(workouts));
};

// Workouts whose save to Supabase failed. Without this, the next fetch
// overwrites local storage with the server copy and the workout is lost.
const UNSYNCED_KEY = 'training_workouts_unsynced';

const getUnsynced = (): Record<string, DailyWorkout> => {
  try {
    return JSON.parse(localStorage.getItem(UNSYNCED_KEY) || '{}') || {};
  } catch {
    return {};
  }
};

const setUnsynced = (map: Record<string, DailyWorkout>) => {
  localStorage.setItem(UNSYNCED_KEY, JSON.stringify(map));
};

const markUnsynced = (workout: DailyWorkout) => setUnsynced({ ...getUnsynced(), [workout.id]: workout });

const clearUnsynced = (id: string) => {
  const map = getUnsynced();
  if (map[id]) {
    delete map[id];
    setUnsynced(map);
  }
};

export const hasUnsyncedWorkouts = () => Object.keys(getUnsynced()).length > 0;

const toRow = (w: DailyWorkout) => ({
  id: w.id,
  date: w.date,
  body_part: w.bodyPart,
  exercises: w.exercises
});

export const fetchWorkouts = async (): Promise<DailyWorkout[]> => {
  const supabase = getSupabase();
  if (!supabase) {
    return getLocalWorkouts();
  }

  const { data, error } = await supabase
    .from('workouts')
    .select('*')
    .order('date', { ascending: false });

  if (error) {
    console.error('Error fetching workouts:', error);
    return getLocalWorkouts(); // Fallback on error
  }

  const parsedData: DailyWorkout[] = data.map(item => ({
    id: item.id,
    date: item.date,
    bodyPart: item.body_part,
    exercises: item.exercises
  }));

  // Keep workouts that never reached the server, and retry uploading them
  const unsynced = Object.values(getUnsynced());
  if (unsynced.length > 0) {
    unsynced.forEach(w => {
      const i = parsedData.findIndex(p => p.id === w.id);
      if (i >= 0) parsedData[i] = w;
      else parsedData.push(w);
    });
    parsedData.sort((a, b) => b.date.localeCompare(a.date));
    const { error: retryError } = await supabase.from('workouts').upsert(unsynced.map(toRow), { onConflict: 'id' });
    if (retryError) {
      console.error('Retrying unsynced workouts failed:', retryError);
    } else {
      setUnsynced({});
    }
  }

  saveLocalWorkouts(parsedData);
  return parsedData;
};

export const saveWorkout = async (workout: DailyWorkout): Promise<boolean> => {
  const supabase = getSupabase();
  if (!supabase) {
    const local = getLocalWorkouts();
    const existingIndex = local.findIndex(w => w.id === workout.id);
    if (existingIndex >= 0) {
      local[existingIndex] = workout;
    } else {
      local.unshift(workout);
    }
    saveLocalWorkouts(local);
    return true;
  }

  const { error } = await supabase
    .from('workouts')
    .upsert(toRow(workout), { onConflict: 'id' });

  const local = getLocalWorkouts();
  const existingIndex = local.findIndex(w => w.id === workout.id);
  if (existingIndex >= 0) {
    local[existingIndex] = workout;
  } else {
    local.unshift(workout);
  }
  saveLocalWorkouts(local);

  if (error) {
    console.error('Error saving workout (kept locally, will retry):', error);
    markUnsynced(workout);
    return false;
  }
  clearUnsynced(workout.id);
  return true;
};

export const deleteWorkout = async (id: string): Promise<boolean> => {
  const supabase = getSupabase();
  if (!supabase) {
    const local = getLocalWorkouts().filter(w => w.id !== id);
    saveLocalWorkouts(local);
    return true;
  }

  clearUnsynced(id);
  const { error } = await supabase
    .from('workouts')
    .delete()
    .eq('id', id);

  const local = getLocalWorkouts().filter(w => w.id !== id);
  saveLocalWorkouts(local);

  if (error) {
    console.error('Error deleting workout (falling back to local):', error);
    return false;
  }
  return true;
};

// Writes backup data to Supabase as well as local storage; writing only to
// local storage is undone by the next fetch, which overwrites it from Supabase.
export const restoreBackupData = async (
  workouts: DailyWorkout[] | undefined,
  weights: import('../types').BodyWeightLog[] | undefined
): Promise<boolean> => {
  if (workouts) saveLocalWorkouts(workouts);
  if (weights) saveLocalWeights(weights);

  const supabase = getSupabase();
  if (!supabase) return true;

  let ok = true;
  if (workouts && workouts.length > 0) {
    const { error } = await supabase
      .from('workouts')
      .upsert(workouts.map(w => ({
        id: w.id,
        date: w.date,
        body_part: w.bodyPart,
        exercises: w.exercises
      })), { onConflict: 'id' });
    if (error) {
      console.error('Error restoring workouts:', error);
      ok = false;
    }
  }
  if (weights && weights.length > 0) {
    const { error } = await supabase
      .from('body_weights')
      .upsert(weights.map(w => ({
        id: w.id,
        date: w.date,
        weight: w.weight
      })), { onConflict: 'id' });
    if (error) {
      console.error('Error restoring weights:', error);
      ok = false;
    }
  }
  return ok;
};

// --- Body Weights ---

const getLocalWeights = (): import('../types').BodyWeightLog[] => {
  const saved = localStorage.getItem('training_weights');
  if (saved) {
    try {
      return JSON.parse(saved);
    } catch (e) {
      return [];
    }
  }
  return [];
};

const saveLocalWeights = (weights: import('../types').BodyWeightLog[]) => {
  localStorage.setItem('training_weights', JSON.stringify(weights));
};

export const fetchWeights = async (): Promise<import('../types').BodyWeightLog[]> => {
  const supabase = getSupabase();
  if (!supabase) {
    return getLocalWeights();
  }

  const { data, error } = await supabase
    .from('body_weights')
    .select('*')
    .order('date', { ascending: true });

  if (error) {
    console.error('Error fetching weights:', error);
    return getLocalWeights();
  }

  const parsedData = data.map(item => ({
    id: item.id,
    date: item.date,
    weight: item.weight
  }));
  saveLocalWeights(parsedData);
  return parsedData;
};

export const saveWeight = async (weightLog: import('../types').BodyWeightLog): Promise<boolean> => {
  const supabase = getSupabase();
  if (!supabase) {
    const local = getLocalWeights();
    const existingIndex = local.findIndex(w => w.date === weightLog.date);
    if (existingIndex >= 0) {
      local[existingIndex] = weightLog;
    } else {
      local.push(weightLog);
      local.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    }
    saveLocalWeights(local);
    return true;
  }

  const { error } = await supabase
    .from('body_weights')
    .upsert({
      id: weightLog.id,
      date: weightLog.date,
      weight: weightLog.weight
    }, { onConflict: 'id' }); // Callers reuse the existing id when editing a date's record

  const local = getLocalWeights();
  const existingIndex = local.findIndex(w => w.date === weightLog.date);
  if (existingIndex >= 0) {
    local[existingIndex] = weightLog;
  } else {
    local.push(weightLog);
    local.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  }
  saveLocalWeights(local);

  if (error) {
    console.error('Error saving weight (falling back to local):', error);
    return false;
  }
  return true;
};

export const deleteWeight = async (id: string): Promise<boolean> => {
  const supabase = getSupabase();
  
  const local = getLocalWeights().filter(w => w.id !== id);
  saveLocalWeights(local);

  if (!supabase) {
    return true;
  }

  const { error } = await supabase
    .from('body_weights')
    .delete()
    .eq('id', id);

  if (error) {
    console.error('Error deleting weight (falling back to local):', error);
    return false;
  }
  return true;
};
