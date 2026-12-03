/**
 * Valida a quantidade digitada à mão em um registro (F4): água em ml e
 * páginas de leitura. Função pura: recebe o texto do campo e devolve o número
 * aceito ou o motivo da recusa, com a mensagem para mostrar.
 *
 * Regras (na ordem):
 * - vazio                     → 'empty'
 * - não é número (badInput do campo, ou texto que não vira número) → 'format'
 * - tem casas decimais        → 'decimal' (nunca arredonda nem trunca em silêncio)
 * - zero ou negativo          → 'min'
 * - acima de `max`            → 'max'
 *
 * A vírgula conta como separador decimal ("2,5" é decimal, não "25").
 *
 * @param {string} raw  valor do campo, como veio
 * @param {{ max:number, unit:string, badInput?:boolean }} opts
 *   unit: como a unidade aparece na mensagem ("ml", "páginas")
 *   badInput: `input.validity.badInput` — o navegador recebeu algo que não é número
 * @returns {{ ok:true, value:number } | { ok:false, reason:'empty'|'format'|'decimal'|'min'|'max', message:string }}
 */
export function validateManualAmount(raw, { max, unit, badInput = false }) {
  const fail = (reason, message) => ({ ok: false, reason, message });
  const text = String(raw ?? '').trim();

  if (badInput) return fail('format', 'Valor inválido: digite apenas números.');
  if (text === '') return fail('empty', `Digite quantos ${unit} quer adicionar.`);

  const n = Number(text.replace(',', '.'));
  if (!Number.isFinite(n)) return fail('format', 'Valor inválido: digite apenas números.');
  if (!Number.isInteger(n)) return fail('decimal', `Use um número inteiro de ${unit}, sem casas decimais.`);
  if (n <= 0) return fail('min', 'O valor precisa ser maior que zero.');
  if (n > max) return fail('max', `O máximo por registro é ${max.toLocaleString('pt-BR')} ${unit}.`);
  return { ok: true, value: n };
}
