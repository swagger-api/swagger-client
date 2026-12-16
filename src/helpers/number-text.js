// Optional `numberReviver` resolve option for numeric literals in parsed documents.
// No module state: the reviver is passed down with each call.
// Without a reviver every function here behaves exactly like the call it replaces.
// With a reviver, `numberReviver(sourceText, parsedNumber)` decides the value of every
// number, so a caller (e.g. swagger-ui) can keep literals a double cannot hold.
import YAML, { JSON_SCHEMA, DEFAULT_SCHEMA, FAILSAFE_SCHEMA, types } from 'js-yaml';

export const isNumberReviver = (fn) => typeof fn === 'function';

const withReviver = (base, reviver) =>
  new YAML.Type(base.tag, {
    kind: 'scalar',
    resolve: base.resolve,
    construct: (data) => {
      const value = base.construct(data);

      return typeof value === 'number' ? reviver(data, value) : value;
    },
    predicate: base.predicate,
    represent: base.represent,
    defaultStyle: base.defaultStyle,
  });

// compiled js-yaml schemas per reviver, so each parse doesn't rebuild them
const schemasByReviver = new WeakMap();

const reviverSchemas = (reviver) => {
  if (!schemasByReviver.has(reviver)) {
    const int = withReviver(types.int, reviver);
    const float = withReviver(types.float, reviver);

    schemasByReviver.set(reviver, {
      json: FAILSAFE_SCHEMA.extend({ implicit: [types.null, types.bool, int, float] }),
      default: DEFAULT_SCHEMA.extend({ implicit: [int, float] }),
    });
  }

  return schemasByReviver.get(reviver);
};

/** js-yaml load with JSON_SCHEMA (`json: true`) or DEFAULT_SCHEMA. */
export const loadYAML = (text, { json = true, numberReviver } = {}) => {
  if (!isNumberReviver(numberReviver)) {
    return json ? YAML.load(text, { schema: JSON_SCHEMA }) : YAML.load(text);
  }

  const schemas = reviverSchemas(numberReviver);

  return YAML.load(text, { schema: json ? schemas.json : schemas.default });
};

export const parseJSON = (text, { numberReviver } = {}) => {
  if (!isNumberReviver(numberReviver)) return JSON.parse(text);

  return JSON.parse(text, (key, value, context) =>
    typeof value === 'number' && context && context.source
      ? numberReviver(context.source, value)
      : value
  );
};
