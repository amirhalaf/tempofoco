/**
 * Valida uma meta escolhida pelo usuário (água por dia, livros por ano). Pura:
 * recebe o texto do campo e devolve o número aceito ou a mensagem da recusa.
 * Nunca arredonda nem ajusta em silêncio ("2,5" é recusado, não vira 2).
 *
 * @param {string} raw  valor do campo, como veio
 * @param {{ min:number, max:number, unit:string, badInput?:boolean }} opts
 * @returns {{ ok:true, value:number } | { ok:false, reason:'empty'|'format'|'decimal'|'range', message:string }}
 */
export function validateGoal(raw, { min, max, unit, badInput = false }) {
  const fail = (reason, message) => ({ ok: false, reason, message });
  const fmt  = (n) => n.toLocaleString('pt-BR');
  const text = String(raw ?? '').trim();

  if (badInput) return fail('format', 'Meta inválida: digite apenas números.');
  if (text === '') return fail('empty', `Digite a meta em ${unit}.`);
  const n = Number(text.replace(',', '.'));
  if (!Number.isFinite(n)) return fail('format', 'Meta inválida: digite apenas números.');
  if (!Number.isInteger(n)) return fail('decimal', `Use um número inteiro de ${unit}.`);
  if (n < min || n > max) return fail('range', `A meta precisa ficar entre ${fmt(min)} e ${fmt(max)} ${unit}.`);
  return { ok: true, value: n };
}
