export { createLocalStorageRepository } from './localStorageRepository.js';
export { createDomNotifier }            from './domNotifier.js';
export { createCalendarRepository }     from './calendarRepository.js';
export { createHabitRepository }        from './habitRepository.js';
export { createBookRepository }         from './bookRepository.js';
export { createReviewRepository }       from './reviewRepository.js';
export { createExerciseRepository }     from './exerciseRepository.js';
export { createWorkoutPlanRepository }  from './workoutPlanRepository.js';
export { createWorkoutSessionRepository } from './workoutSessionRepository.js';
export { createCardioRepository }       from './cardioRepository.js';
export { createStorageFailureAlert }  from './storageFailureAlert.js';
export { createTabOwnership }         from './tabOwnership.js';
export { readStorageSnapshot }        from './localStorageSnapshot.js';
export { createXpLedgerRepository }   from './xpLedgerRepository.js';
export { createAuthSession }          from './authSession.js';
// Etapa 11b: base/fila da sincronização e a porta local. Exportar não abre
// nada: o banco só é aberto no modo conta (11c). A porta do servidor
// (supabaseSync.js) tem rede e NÃO entra aqui: só por import() dinâmico.
export { createIndexedDbSyncStore }   from './indexedDbSyncStore.js';
export { createLocalSyncSource }      from './localSyncSource.js';
