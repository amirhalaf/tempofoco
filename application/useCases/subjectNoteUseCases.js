import { fmtD } from '../../shared/utils.js';
import { createSubjectNote } from '../../domain/entities/subjectNote.js';

/**
 * @param {{ getState, setState, repository, notifier }} ctx
 */
export function makeSubjectNoteUseCases({ getState, setState, repository, notifier }) {

  /**
   * Salva N1/N2/N3 de uma matéria.
   * Se já existia nota anterior com valores, salva snapshot no histórico antes de sobrescrever.
   */
  function saveNote({ subject, n1, n2, n3, max, minAvg, mode }) {
    if (!subject) { notifier.notify('Matéria não identificada.', 'err'); return false; }

    const state    = getState();
    const notes    = [...(state.subjectNotes || [])];
    const idx      = notes.findIndex(n => n.subject === subject);
    const cur      = idx >= 0 ? notes[idx] : createSubjectNote({ subject });
    const resolvedMax    = max    || 10;
    const resolvedMinAvg = minAvg ?? +(resolvedMax * 0.7).toFixed(2);
    const resolvedMode   = mode   || 'media';

    const hadValues = cur.n1 !== null || cur.n2 !== null || cur.n3 !== null;
    const history   = hadValues
      ? [...cur.history, {
          n1: cur.n1, n2: cur.n2, n3: cur.n3,
          max: cur.max, minAvg: cur.minAvg, mode: cur.mode,
          savedAt: fmtD(new Date()),
        }].slice(-10)
      : cur.history;

    const updated = { ...cur, n1, n2, n3, max: resolvedMax, minAvg: resolvedMinAvg, mode: resolvedMode, history };
    if (idx >= 0) notes[idx] = updated; else notes.push(updated);

    setState({ ...state, subjectNotes: notes });
    repository.save(getState());
    notifier.notify('Notas salvas!', 'ok');
    return true;
  }

  function removeNote(subject) {
    const state = getState();
    setState({ ...state, subjectNotes: (state.subjectNotes || []).filter(n => n.subject !== subject) });
    repository.save(getState());
  }

  return { saveNote, removeNote };
}
