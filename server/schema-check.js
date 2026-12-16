'use strict';
/*
  Kleiner Prüfer für den Teil von OpenAPI/JSON-Schema, den die Beschreibung benutzt:
  type, enum, required, properties, additionalProperties, items, minItems, maxItems, minLength, maxLength,
  pattern, minimum, maximum, minProperties, nullable, allOf, oneOf, $ref.
  Der Server prüft damit Eingaben, die Tests prüfen damit Antworten. So gibt es nur eine Quelle der Wahrheit: die Datei.
*/

function loeseAuf(spec, ref) {
  if (!ref.startsWith('#/')) throw new Error(`Nur interne Verweise werden unterstützt: ${ref}`);
  let o = spec;
  for (const k of ref.slice(2).split('/')) {
    if (o === undefined || o === null || !Object.hasOwn(o, k)) throw new Error(`Verweis nicht gefunden: ${ref}`);
    o = o[k];
  }
  return o;
}

function artIstGleich(typ, wert) {
  switch (typ) {
    case 'object': return wert !== null && typeof wert === 'object' && !Array.isArray(wert);
    case 'array': return Array.isArray(wert);
    case 'string': return typeof wert === 'string';
    case 'boolean': return typeof wert === 'boolean';
    case 'number': return typeof wert === 'number' && Number.isFinite(wert);
    case 'integer': return Number.isInteger(wert);
    default: throw new Error(`Unbekannter Typ in der Beschreibung: ${typ}`);
  }
}

/* Gibt eine Liste von Fehlermeldungen zurück, leer wenn der Wert zum Schema passt. */
function pruefe(schema, wert, spec, pfad = '$', fehler = []) {
  if (schema.$ref) return pruefe(loeseAuf(spec, schema.$ref), wert, spec, pfad, fehler);
  if (wert === null) {
    if (!schema.nullable) fehler.push(`${pfad}: null ist nicht erlaubt`);
    return fehler;
  }
  if (schema.allOf) for (const s of schema.allOf) pruefe(s, wert, spec, pfad, fehler);
  if (schema.oneOf) {
    const passend = schema.oneOf.filter(s => pruefe(s, wert, spec, pfad, []).length === 0).length;
    if (passend !== 1) fehler.push(`${pfad}: passt auf ${passend} statt genau eine der erlaubten Formen`);
  }
  if (schema.type && !artIstGleich(schema.type, wert)) {
    fehler.push(`${pfad}: erwartet ${schema.type}`);
    return fehler;
  }
  if (schema.enum && !schema.enum.includes(wert)) fehler.push(`${pfad}: erlaubt sind ${schema.enum.join(', ')}`);
  if (typeof wert === 'string') {
    if (schema.minLength !== undefined && wert.length < schema.minLength) fehler.push(`${pfad}: mindestens ${schema.minLength} Zeichen`);
    if (schema.maxLength !== undefined && wert.length > schema.maxLength) fehler.push(`${pfad}: höchstens ${schema.maxLength} Zeichen`);
    if (schema.pattern && !new RegExp(schema.pattern).test(wert)) fehler.push(`${pfad}: hat nicht das erwartete Format`);
  }
  if (typeof wert === 'number') {
    if (schema.minimum !== undefined && wert < schema.minimum) fehler.push(`${pfad}: mindestens ${schema.minimum}`);
    if (schema.maximum !== undefined && wert > schema.maximum) fehler.push(`${pfad}: höchstens ${schema.maximum}`);
  }
  if (Array.isArray(wert)) {
    if (schema.minItems !== undefined && wert.length < schema.minItems) fehler.push(`${pfad}: mindestens ${schema.minItems} Einträge`);
    if (schema.maxItems !== undefined && wert.length > schema.maxItems) fehler.push(`${pfad}: höchstens ${schema.maxItems} Einträge`);
    if (schema.items) wert.forEach((w, i) => pruefe(schema.items, w, spec, `${pfad}[${i}]`, fehler));
  }
  if (artIstGleich('object', wert)) {
    const keys = Object.keys(wert);
    if (schema.minProperties !== undefined && keys.length < schema.minProperties) fehler.push(`${pfad}: mindestens ${schema.minProperties} Angabe(n)`);
    for (const r of schema.required || []) if (!Object.hasOwn(wert, r)) fehler.push(`${pfad}.${r}: fehlt`);
    const props = schema.properties || {};
    for (const k of keys) {
      if (Object.hasOwn(props, k)) pruefe(props[k], wert[k], spec, `${pfad}.${k}`, fehler);
      else if (schema.additionalProperties === false) fehler.push(`${pfad}.${k}: unbekanntes Feld`);
      else if (schema.additionalProperties && typeof schema.additionalProperties === 'object') pruefe(schema.additionalProperties, wert[k], spec, `${pfad}.${k}`, fehler);
    }
  }
  return fehler;
}

module.exports = { pruefe, loeseAuf };
