import * as undici from 'undici';

import SwaggerClient from '../../src/index.js';
import {
  isNumberText,
  loadYAML,
  NumberText,
  parseJSON,
  parseJSONWithNumberText,
} from '../../src/helpers/number-text.js';
import { plugins } from '../../src/resolver/specmap/index.js';

// marks the literals a double cannot hold, like swagger-ui's reviver
const reviver = (text, value) => (String(value) !== text ? `M:${text}` : value);

const EXTERNAL = 'maximum: 9999999999999.999999\nminimum: 1\n';

describe('helpers/number-text', () => {
  test('without a reviver behaves like JSON.parse / js-yaml', () => {
    expect(parseJSON('{"a":9999999999999.999999}')).toEqual({ a: 10000000000000 });
    expect(loadYAML('a: 9999999999999.999999')).toEqual({ a: 10000000000000 });
    expect(loadYAML('a: 9999999999999.999999', { json: false })).toEqual({ a: 10000000000000 });
  });

  test('with a reviver every number goes through it', () => {
    const numberReviver = reviver;
    const expected = { a: 'M:9999999999999.999999', b: 1 };

    const fromJSON = parseJSON('{"a":9999999999999.999999,"b":1}', { numberReviver });
    const fromYAML = loadYAML('a: 9999999999999.999999\nb: 1', { numberReviver });
    const fromYAMLDefaultSchema = loadYAML('a: 9999999999999.999999\nb: 1', {
      json: false,
      numberReviver,
    });

    expect(fromJSON).toEqual(expected);
    expect(fromYAML).toEqual(expected);
    expect(fromYAMLDefaultSchema).toEqual(expected);
  });

  describe('parseJSONWithNumberText', () => {
    test.each([
      '9999999999999.999999',
      '9223372036854775807',
      '-9223372036854775808',
      '0.0000001',
      '1.00000000000000000001e5',
    ])('should keep the source text of %s', (source) => {
      const value = parseJSONWithNumberText(source);

      expect(value).toBeInstanceOf(NumberText);
      expect(String(value)).toBe(source);
      expect(JSON.stringify({ a: [value] })).toBe(`{"a":[${source}]}`);
    });

    test.each(['0', '-0', '5', '1.5', '1.50', '100', '1e3', '1E21', '1.5e300', '0.001', '1e400'])(
      'should parse %s like JSON.parse',
      (source) => {
        expect(parseJSONWithNumberText(source)).toBe(JSON.parse(source));
      }
    );

    test('should leave other values alone', () => {
      const json = '{"a":"9223372036854775807","b":[true,null],"c":{"d":1}}';

      expect(parseJSONWithNumberText(json)).toEqual(JSON.parse(json));
      expect(() => parseJSONWithNumberText('abc')).toThrow(SyntaxError);
    });
  });

  test('isNumberText recognizes number objects of callers', () => {
    const callerNumber = { toJSON: () => JSON.rawJSON('9223372036854775807') };

    expect(isNumberText(new NumberText('1'))).toBe(true);
    expect(isNumberText(callerNumber)).toBe(true);
    expect([1, '1', null, undefined, {}, [], new Date()].some(isNumberText)).toBe(false);
  });

  describe('resolve option, external documents', () => {
    let mockAgent;
    let originalGlobalDispatcher;

    beforeEach(() => {
      SwaggerClient.clearCache();
      mockAgent = new undici.MockAgent();
      mockAgent.disableNetConnect();
      originalGlobalDispatcher = undici.getGlobalDispatcher();
      undici.setGlobalDispatcher(mockAgent);
      mockAgent
        .get('https://example.com')
        .intercept({ path: '/external.yaml' })
        .reply(200, EXTERNAL)
        .persist();
    });

    afterEach(() => {
      undici.setGlobalDispatcher(originalGlobalDispatcher);
      mockAgent = null;
      originalGlobalDispatcher = null;
    });

    const spec = (version) => ({
      ...version,
      info: { title: 't', version: '1' },
      paths: {},
      components: { schemas: { Ext: { $ref: 'https://example.com/external.yaml' } } },
    });

    const resolveExt = async (version, options) => {
      const { spec: resolved, errors } = await SwaggerClient.resolve({
        spec: spec(version),
        ...options,
      });

      expect(errors).toEqual([]);

      return resolved.components.schemas.Ext;
    };

    test.each([[{ openapi: '3.0.3' }], [{ openapi: '3.1.0' }]])(
      '%j: the reviver applies to that call only, in either order',
      async (version) => {
        const plainFirst = await resolveExt(version);
        const revived = await resolveExt(version, { numberReviver: reviver });
        const plainAfter = await resolveExt(version);

        expect(plainFirst.maximum).toBe(10000000000000);
        expect(revived.maximum).toBe('M:9999999999999.999999');
        expect(revived.minimum).toBe(1);
        expect(plainAfter.maximum).toBe(10000000000000);
      }
    );

    test('documents parsed with a reviver are cached apart from the others', async () => {
      const url = 'https://example.com/external.yaml';

      await resolveExt({ openapi: '3.0.3' }, { numberReviver: reviver });

      expect(plugins.refs.docCache[url]).toBeUndefined();
      expect(plugins.refs.docCacheFor(reviver)[url].maximum).toBe('M:9999999999999.999999');

      await resolveExt({ openapi: '3.0.3' });

      expect(plugins.refs.docCache[url].maximum).toBe(10000000000000);

      SwaggerClient.clearCache();

      expect(plugins.refs.docCacheFor(reviver)[url]).toBeUndefined();
    });

    test('resolveSubtree passes the option on', async () => {
      const { spec: resolved, errors } = await SwaggerClient.resolveSubtree(
        spec({ openapi: '3.0.3' }),
        ['components', 'schemas', 'Ext'],
        { numberReviver: reviver }
      );

      expect(errors).toEqual([]);
      expect(resolved.maximum).toBe('M:9999999999999.999999');
    });
  });
});
