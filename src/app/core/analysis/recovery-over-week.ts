interface RecoveryLog {
  readiness: number | null;
  fatigue: number | null;
  discomfort_areas?: readonly string[];
  discomfort_score?: number | null;
}

export interface WeeklyRecovery {
  highFatigue: boolean;
  discomfort: boolean;
}

/** Lunes a medianoche en la hora local del dispositivo. */
export function mondayOfWeek(date: Date): Date {
  const monday = new Date(date);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  monday.setHours(0, 0, 0, 0);
  return monday;
}

export function recoveryOverWeek(workouts: readonly RecoveryLog[], exerciseAreas?: readonly string[]): WeeklyRecovery {
  const average = (key: 'fatigue' | 'readiness') => {
    const values = workouts.map((workout) => workout[key]).filter((value): value is number => value !== null);
    return values.length ? values.reduce((total, value) => total + value, 0) / values.length : null;
  };
  return {
    highFatigue: (average('fatigue') ?? 0) >= 4 || (average('readiness') ?? 5) <= 2,
    discomfort: workouts.some((workout) => {
      const reported = workout.discomfort_areas ?? [];
      if (!reported.length) return (workout.discomfort_score ?? 0) > 0;
      if (!exerciseAreas) return true;
      return reported.some((area) => exerciseAreas.includes(area));
    }),
  };
}

export function weeklyRecoveryReason(recovery: WeeklyRecovery): string | null {
  if (recovery.discomfort) return 'Hubo molestias la semana anterior. Mantén el esfuerzo y revisa la zona.';
  if (recovery.highFatigue) return 'Hubo fatiga alta la semana anterior. Mantén el esfuerzo hasta recuperarte.';
  return null;
}
