// https://github.com/swagger-api/swagger-client/issues/2713
import { buildRequest } from '../../src/execute/index.js';

const URL_ENCODED = 'application/x-www-form-urlencoded';
const MULTIPART = 'multipart/form-data';

const build = ({ requestBody, encoding, openapi = '3.0.4', mediaType = URL_ENCODED }) =>
  buildRequest({
    spec: {
      openapi,
      paths: {
        '/form': {
          post: {
            operationId: 'postForm',
            requestBody: {
              content: {
                [mediaType]: {
                  schema: { type: 'object' },
                  ...(encoding && { encoding }),
                },
              },
            },
          },
        },
      },
    },
    operationId: 'postForm',
    requestBody,
  });

describe('default serialization of arrays in application/x-www-form-urlencoded', () => {
  test.each(['3.0.4', '3.1.0', '3.2.0'])(
    'should repeat the key for every array item in OpenAPI %s',
    (openapi) => {
      const req = build({ openapi, requestBody: { vals: ['a', 'b'] } });

      expect(req).toEqual({
        method: 'POST',
        url: '/form',
        credentials: 'same-origin',
        headers: { 'Content-Type': URL_ENCODED },
        body: 'vals=a&vals=b',
      });
    }
  );

  test('should repeat the key when Encoding Object does not define serialization', () => {
    expect(build({ requestBody: { vals: ['a', 'b'] }, encoding: {} }).body).toEqual(
      'vals=a&vals=b'
    );
    expect(build({ requestBody: { vals: ['a', 'b'] }, encoding: { vals: {} } }).body).toEqual(
      'vals=a&vals=b'
    );
  });

  test('should repeat the key when array is provided as JSON string', () => {
    expect(build({ requestBody: { vals: '["a","b"]' } }).body).toEqual('vals=a&vals=b');
    expect(build({ requestBody: '{"vals":["a","b"]}' }).body).toEqual('vals=a&vals=b');
  });

  test('should percent-encode every array item', () => {
    expect(build({ requestBody: { 'vals[]': ['a,b', 'c&d=e f'] } }).body).toEqual(
      'vals%5B%5D=a%2Cb&vals%5B%5D=c%26d%3De%20f'
    );
  });

  test('should stringify every complex array item', () => {
    expect(build({ requestBody: { vals: [{ a: 1 }, { b: 2 }] } }).body).toEqual(
      'vals=%7B%22a%22%3A1%7D&vals=%7B%22b%22%3A2%7D'
    );
  });

  test.each([
    [['a']],
    [['a', 'b']],
    [[1, true, null]],
    [["it's (a) *test*!", 'ž']],
    [[{ a: 1 }, ['b']]],
    [[]],
  ])('should serialize %j the same way as explicit `style: form`', (vals) => {
    const requestBody = { before: 1, vals, after: 2 };

    expect(build({ requestBody }).body).toEqual(
      build({ requestBody, encoding: { vals: { style: 'form' } } }).body
    );
  });
});

describe('serialization that must not be affected by the array default', () => {
  test.each([
    [{ explode: false }, 'vals=a,b'],
    [{ explode: true }, 'vals=a&vals=b'],
    [{ allowReserved: true }, 'vals=a&vals=b'],
    [{ style: 'form' }, 'vals=a&vals=b'],
    [{ style: 'form', explode: false }, 'vals=a,b'],
    [{ style: 'spaceDelimited' }, 'vals=a%20b'],
    [{ style: 'pipeDelimited' }, 'vals=a|b'],
    [{ contentType: 'application/json' }, 'vals=%5B%22a%22%2C%22b%22%5D'],
  ])('should respect explicit Encoding Object %j', (vals, expected) => {
    expect(build({ requestBody: { vals: ['a', 'b'] }, encoding: { vals } }).body).toEqual(expected);
  });

  test('should stringify objects and keep primitives', () => {
    expect(
      build({ requestBody: { obj: { a: [1, 2] }, str: 'a,b', num: 1, bool: true } }).body
    ).toBe('obj=%7B%22a%22%3A%5B1%2C2%5D%7D&str=a%2Cb&num=1&bool=true');
  });

  test('should respect `deepObject` style for objects', () => {
    expect(
      build({ requestBody: { obj: { a: 1 } }, encoding: { obj: { style: 'deepObject' } } }).body
    ).toEqual('obj%5Ba%5D=1');
  });

  test('should not change multipart/form-data', () => {
    const req = build({
      mediaType: MULTIPART,
      requestBody: { vals: ['a', 'b'], objs: [{ a: 1 }] },
    });

    expect(Array.from(req.formdata)).toEqual([
      ['vals', 'a,b'],
      ['objs', '[{"a":1}]'],
    ]);
  });

  test.each([
    [undefined, 'vals=a,b'],
    ['csv', 'vals=a,b'],
    ['pipes', 'vals=a|b'],
    ['multi', 'vals=a&vals=b'],
  ])('should not change Swagger 2.0 `collectionFormat: %s`', (collectionFormat, expected) => {
    const req = buildRequest({
      spec: {
        swagger: '2.0',
        paths: {
          '/form': {
            post: {
              operationId: 'postForm',
              consumes: [URL_ENCODED],
              parameters: [
                {
                  name: 'vals',
                  in: 'formData',
                  type: 'array',
                  items: { type: 'string' },
                  ...(collectionFormat && { collectionFormat }),
                },
              ],
            },
          },
        },
      },
      operationId: 'postForm',
      parameters: { vals: ['a', 'b'] },
    });

    expect(req.body).toEqual(expected);
  });
});
