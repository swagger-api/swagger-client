import { buildRequest } from '../../../src/execute/index.js';

const INT = '9223372036854775807';
const DECIMAL = '9999999999999.999999';

const spec = (operation) => ({
  openapi: '3.0.4',
  servers: [{ url: 'https://example.com' }],
  paths: { '/one': { post: { operationId: 'postOne', ...operation } } },
});

const buildForm = (mediaType, requestBody, encoding) =>
  buildRequest({
    spec: spec({
      requestBody: { content: { [mediaType]: { schema: { type: 'object' }, encoding } } },
    }),
    operationId: 'postOne',
    requestBody,
  }).body;

const buildQuery = (parameter, value) =>
  decodeURIComponent(
    buildRequest({
      spec: spec({ parameters: [{ name: 'q', in: 'query', ...parameter }] }),
      operationId: 'postOne',
      parameters: { q: value },
    }).url
  ).split('?')[1];

// number object of a caller, like the one swagger-ui passes in arrays
const callerNumber = (source) => ({
  toString: () => source,
  toJSON: () => JSON.rawJSON(source),
});

describe('OAS 3 execute: numbers a double cannot hold', () => {
  describe('application/x-www-form-urlencoded', () => {
    const build = (body, encoding) =>
      decodeURIComponent(buildForm('application/x-www-form-urlencoded', body, encoding));

    test('should send fields exactly', () => {
      expect(build({ id: INT, amount: DECIMAL, small: '1.5', text: 'hello' })).toBe(
        `id=${INT}&amount=${DECIMAL}&small=1.5&text=hello`
      );
    });

    test('should send nested values exactly', () => {
      expect(build({ obj: `{"n":${INT},"list":[${DECIMAL},5]}` })).toBe(
        `obj={"n":${INT},"list":[${DECIMAL},5]}`
      );
    });

    test('should send a request body given as JSON text exactly', () => {
      expect(build(`{"id":${INT},"obj":{"n":${DECIMAL}}}`)).toBe(`id=${INT}&obj={"n":${DECIMAL}}`);
    });

    test('should keep the array format of plain numbers', () => {
      expect(build({ list: [1, 5] })).toBe('list=1,5');
      expect(build({ list: `[${INT},5]` })).toBe(`list=${INT},5`);
      expect(build({ list: [callerNumber(INT), 5] })).toBe(`list=${INT},5`);
    });

    test('should respect the Encoding Object', () => {
      const encoding = { list: { style: 'form', explode: true } };

      expect(build({ list: [callerNumber(INT), 5] }, encoding)).toBe(`list=${INT}&list=5`);
    });
  });

  test('multipart/form-data should send every value exactly', async () => {
    const body = buildForm(
      'multipart/form-data',
      { id: INT, obj: `{"n":${INT}}`, json: `{"d":${DECIMAL}}`, list: [callerNumber(INT), 5] },
      { json: { contentType: 'application/json' } }
    );

    expect(body.get('id')).toBe(INT);
    expect(body.get('obj')).toBe(`{"n":${INT}}`);
    expect(await body.get('json').text()).toBe(`{"d":${DECIMAL}}`);
    expect(body.get('list')).toBe(`${INT},5`);
  });

  describe('object query parameter', () => {
    const value = `{"id":${INT},"list":[${DECIMAL}]}`;
    const schema = { type: 'object' };

    test.each([
      [{ style: 'deepObject', explode: true }, `q[id]=${INT}&q[list]=[${DECIMAL}]`],
      [{ style: 'form', explode: true }, `id=${INT}&list=[${DECIMAL}]`],
      [{ style: 'form', explode: false }, `q=id,${INT},list,[${DECIMAL}]`],
    ])('should be sent exactly with %j', (style, expected) => {
      expect(buildQuery({ schema, ...style }, value)).toBe(expected);
    });
  });

  test('array parameter with JSON content should be sent exactly', () => {
    const content = { 'application/json': { schema: { type: 'array' } } };

    expect(buildQuery({ content }, [INT, '5'])).toBe(`q=[${INT},5]`);
  });
});
