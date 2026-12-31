import * as undici from 'undici';

import http from '../../src/http/index.js';
import {
  serializeRequest,
  encodeFormOrQuery,
  stringifyQuery,
} from '../../src/http/serializers/request/index.js';
import { isFile } from '../../src/http/serializers/request/file.js';
import {
  serializeResponse,
  serializeHeaders,
  shouldDownloadAsText,
} from '../../src/http/serializers/response/index.js';

describe('http', () => {
  let mockAgent;
  let originalGlobalDispatcher;

  beforeEach(() => {
    mockAgent = new undici.MockAgent();
    originalGlobalDispatcher = undici.getGlobalDispatcher();
    undici.setGlobalDispatcher(mockAgent);
  });

  afterEach(() => {
    undici.setGlobalDispatcher(originalGlobalDispatcher);
    mockAgent = null;
    originalGlobalDispatcher = null;
  });

  test('should be able to GET a url', () => {
    const mockPool = mockAgent.get('http://swagger.io');
    mockPool
      .intercept({ path: '/' })
      .reply(200, 'hi', { headers: { 'Content-Type': 'text/plain' } });

    return http({
      url: 'http://swagger.io',
    }).then((res) => {
      expect(res.status).toEqual(200);
      expect(res.text).toEqual('hi');
    });
  });

  test('should always load a spec as text', () => {
    const mockPool = mockAgent.get('http://swagger.io');
    mockPool
      .intercept({ path: '/somespec' })
      .reply(200, 'key: val', { headers: { 'Content-Type': 'application/octet-stream' } });

    return http({ url: 'http://swagger.io/somespec', loadSpec: true }).then((res) => {
      expect(res.status).toEqual(200);
      expect(res.text).toEqual('key: val');
    });
  });

  test('should include status code and response with HTTP Error', () => {
    const mockPool = mockAgent.get('http://swagger.io');
    mockPool
      .intercept({ path: '/' })
      .reply(400, 'hi', { headers: { 'Content-Type': 'text/plain' } });

    return http({
      url: 'http://swagger.io',
    }).then(
      () => {
        throw new Error('Expected rejection for HTTP status 400');
      },
      (err) => {
        expect(err.status).toEqual(400);
        expect(err.statusCode).toEqual(400);
        expect(err.response.text).toEqual('hi');
      }
    );
  });

  test('should call request interceptor', () => {
    const mockPool = mockAgent.get('http://swagger.io');
    mockPool
      .intercept({ path: '/' })
      .reply(200, 'hi', { headers: { 'Content-Type': 'text/plain' } });

    return http({
      url: 'http://swagger.io',
      requestInterceptor: (req) => {
        req.headers.mystatus = 200;
        return req;
      },
    }).then((res) => {
      expect(res.status).toEqual(200);
    });
  });

  test('should allow the requestInterceptor to return a promise', () => {
    const mockPool = mockAgent.get('http://swagger.io');
    mockPool
      .intercept({ path: '/' })
      .reply(200, 'hi', { headers: { 'Content-Type': 'text/plain' } });

    return http({
      url: 'http://swagger.io',
      requestInterceptor: (req) =>
        new Promise((resolve) => {
          setTimeout(() => {
            req.headers.mystatus = 200;
            resolve(req);
          }, 20);
        }),
    }).then((res) => {
      expect(res.status).toEqual(200);
    });
  });

  test('should apply responseInterceptor to error responses', () => {
    const mockPool = mockAgent.get('http://swagger.io');
    mockPool
      .intercept({ path: '/' })
      .reply(400, 'hi', { headers: { 'Content-Type': 'text/plain' } });

    return http({
      url: 'http://swagger.io',
      responseInterceptor: (res) => {
        res.testValue = 5;
      },
    }).then(
      () => {
        throw new Error('Expected rejection for HTTP status 400');
      },
      (err) => {
        expect(err.response.testValue).toEqual(5);
      }
    );
  });

  test('should allow the responseInterceptor to return a promise for a final response', () => {
    mockAgent
      .get('http://swagger.io')
      .intercept({ path: '/' })
      .reply(400, 'doit', { headers: { 'Content-Type': 'text/plain' } });
    mockAgent
      .get('http://example.com')
      .intercept({ path: '/' })
      .reply(200, 'hi', { headers: { 'Content-Type': 'text/plain' } });

    return http({
      url: 'http://swagger.io',
      responseInterceptor: () =>
        http({
          url: 'http://example.com',
        }),
    }).then((res) => {
      expect(res.status).toEqual(200);
      expect(res.text).toEqual('hi');
    });
  });

  test('should set responseError on responseInterceptor Error', () => {
    const mockPool = mockAgent.get('http://swagger.io');
    mockPool
      .intercept({ path: '/' })
      .reply(400, 'hi', { headers: { 'Content-Type': 'text/plain' } });

    const testError = new Error();
    return http({
      url: 'http://swagger.io',
      responseInterceptor: () => {
        throw testError;
      },
    }).then(
      () => {
        throw new Error('Expected rejection for HTTP status 400');
      },
      (err) => {
        expect(err.response).toBeFalsy();
        expect(err.responseError).toBe(testError);
      }
    );
  });

  describe('serializeHeaders', () => {
    test('should handle FetchAPI Headers object, which is iterable', () => {
      // Given
      expect(global.Headers).toBeInstanceOf(Function);
      const headers = new Headers(); // eslint-disable-line no-undef
      headers.append('Authorization', 'Basic hoop-la');
      headers.append('Content-Type', 'application/oai.json');

      // When
      const serializedHeaders = serializeHeaders(headers);

      // Then
      expect(serializedHeaders).toEqual({
        authorization: 'Basic hoop-la',
        'content-type': 'application/oai.json',
      });
    });

    test('should handle two of the same headers', () => {
      // Given
      expect(global.Headers).toBeInstanceOf(Function);
      const headers = new Headers(); // eslint-disable-line no-undef
      headers.append('Authorization', 'Basic hoop-la');
      headers.append('Authorization', 'Advanced hoop-la');

      // When
      const serializedHeaders = serializeHeaders(headers);

      // Then
      expect(serializedHeaders).toEqual({
        authorization: ['Basic hoop-la', 'Advanced hoop-la'],
      });
    });

    test('should handle multiple headers', () => {
      // Given
      expect(global.Headers).toBeInstanceOf(Function);
      const headers = new Headers(); // eslint-disable-line no-undef
      headers.append('Authorization', 'Basic hoop-la');
      headers.append('Authorization', 'Advanced hoop-la');
      headers.append('Authorization', 'Super-Advanced hoop-la');

      // When
      const serializedHeaders = serializeHeaders(headers);

      // Then
      expect(serializedHeaders).toEqual({
        authorization: ['Basic hoop-la', 'Advanced hoop-la', 'Super-Advanced hoop-la'],
      });
    });
  });

  describe('serializeRequest', () => {
    test('should add query into URL ( with exising url )', () => {
      const req = {
        url: 'https://swagger.io?one=1&two=1',
        query: {
          two: {
            value: 2,
          },
          three: {
            value: 3,
          },
        },
      };
      expect(serializeRequest(req)).toEqual({
        url: 'https://swagger.io?one=1&two=2&three=3',
      });
    });

    test('should not encode form-data', () => {
      const req = {
        headers: {
          'Content-Type': 'multipart/form-data',
        },
        form: {
          testJson: {
            value: '{"name": "John"}',
          },
        },
      };
      serializeRequest(req);
      const fdArrayItem = req.formdata.getAll('testJson');
      expect(fdArrayItem.length).toEqual(1);
      expect(fdArrayItem[0]).toEqual('{"name": "John"}');
    });
  });

  describe('stringifyQuery', () => {
    test('should encode by default', () => {
      const queryObject = { a: '&' };

      expect(stringifyQuery(queryObject)).toEqual('a=%26');
    });

    test('should support encode option', () => {
      const queryObject = { a: '&' };

      expect(stringifyQuery(queryObject, { encode: false })).toEqual('a=&');
      expect(stringifyQuery(queryObject, { encode: true })).toEqual('a=%26');
    });

    test('should handle Date object instances', () => {
      const queryObject = {
        date: new Date(Date.UTC(1995, 11, 17, 2, 24, 0)),
      };

      expect(stringifyQuery(queryObject)).toEqual('date=1995-12-17T02%3A24%3A00.000Z');
    });

    test('should support nested object', () => {
      const queryObject = {
        a: { b: { c: 1 } },
      };

      expect(stringifyQuery(queryObject, { encode: false })).toEqual('a[b][c]=1');
    });

    test('should support nested arrays', () => {
      const queryObject = {
        a: ['b', ['c', 'd']],
      };

      expect(stringifyQuery(queryObject, { encode: false })).toEqual('a=b&a=c&a=d');
    });

    test('should support nested objects and arrays', () => {
      const queryObject = {
        a: { b: { c: ['d', ['e']] } },
      };

      expect(stringifyQuery(queryObject, { encode: false })).toEqual('a[b][c]=d&a[b][c]=e');
    });
  });

  describe('encodeFormOrQuery', () => {
    test('should parse a query object into a query string', () => {
      const req = {
        query: {
          one: {
            value: 1,
          },
          two: {
            value: 2,
          },
          three: {
            value: false,
          },
        },
      };

      expect(encodeFormOrQuery(req.query)).toEqual('one=1&two=2&three=false');
    });

    test('should parse a generic object into a query string', () => {
      const data = {
        one: 1,
        two: 'two',
        three: false,
      };

      expect(encodeFormOrQuery(data)).toEqual('one=1&two=two&three=false');
    });

    test('should handle arrays', () => {
      const req = {
        query: {
          id: {
            value: [1, 2],
          },
        },
      };

      expect(encodeFormOrQuery(req.query)).toEqual('id=1,2');
    });

    test('should handle custom array serialization', () => {
      const mockPool = mockAgent.get('http://swagger.io');
      mockPool
        .intercept({ path: '/', query: 'anotherOne=one,two&evenMore=hi&bar=1%202%203' })
        .reply(200, 'response body', { headers: { 'Content-Type': 'applicaton/json' } });

      const req = {
        url: 'http://example.com',
        method: 'GET',
        query: {
          anotherOne: ['one', 'two'], // No collection format
          evenMore: 'hi', // string, not an array
          bar: {
            // has a collectionFormat, so we need a way of indicating it
            collectionFormat: 'ssv',
            value: [1, 2, 3],
          },
        },
      };

      return http('http://example.com', req).then((response) => {
        expect(response.url).toEqual(
          'http://example.com/?anotherOne=one,two&evenMore=hi&bar=1%202%203'
        );
        expect(response.status).toEqual(200);
      });
    });

    test('should remove newlines from header values', () => {
      const mockPool = mockAgent.get('http://example.com');
      mockPool
        .intercept({
          path: '/',
          headers: {
            WilliamCWilliamsHeader: 'so much depends upon a red wheel barrow',
          },
        })
        .reply(200, 'so much depends upon a red wheel barrow', {
          headers: { 'Content-Type': 'text/plain' },
        });
      const req = {
        url: 'http://example.com',
        method: 'GET',
        headers: {
          WilliamCWilliamsHeader: 'so much depends\nupon\n\na red wheel\nbarrow',
        },
      };

      return http('http://example.com', req).then((response) => {
        expect(response.url).toEqual('http://example.com/');
        expect(response.data.toString()).toEqual('so much depends upon a red wheel barrow');
      });
    });
  });

  describe('serializeResponse', () => {
    test('should serialize fetch-like response and call serializeHeaders', () => {
      const response = new Response('data', {
        // eslint-disable-line no-undef
        status: 200,
        headers: {
          Authorization: 'Basic hoop-la, Advanced hoop-la',
          'Content-Type': 'text/plain',
        },
      });

      return serializeResponse(response, 'https://swagger.io').then((serializedResponse) => {
        expect(serializedResponse.headers).toEqual({
          authorization: ['Basic hoop-la', 'Advanced hoop-la'],
          'content-type': 'text/plain',
        });
      });
    });

    test('should set .text and .data to body Blob or Buffer for binary response', () => {
      const headers = { 'Content-Type': 'application/octet-stream' };
      const body = 'body data';
      const mockPool = mockAgent.get('http://swagger.io');
      mockPool.intercept({ path: '/' }).reply(200, body, { headers });

      let originalRes;

      return fetch('http://swagger.io')
        .then((_res) => {
          // eslint-disable-line no-undef
          originalRes = _res;
          return serializeResponse(_res, 'https://swagger.io');
        })
        .then((resSerialize) => {
          expect(resSerialize.data).toBe(resSerialize.text);
          if (originalRes.blob) {
            expect(Object.prototype.toString.call(resSerialize.data)).toBe('[object Blob]');
          } else {
            expect(resSerialize.data).toBeInstanceOf(Buffer);
            expect(resSerialize.data).toEqual(Buffer.from(body));
          }
        });
    });

    test('should not alter the bytes of a zip archive of json documents', async () => {
      const headers = { 'Content-Type': 'application/vnd.sdmx.data+json-zip;version=1.0.0' };
      // zip local file header signature, followed by bytes that are not valid UTF-8
      const bytes = [0x50, 0x4b, 0x03, 0x04, 0x00, 0x80, 0xff, 0xfe];
      const response = new Response(new Uint8Array(bytes), { headers });

      const { data } = await serializeResponse(response, 'https://swagger.io');

      expect(Object.prototype.toString.call(data)).toBe('[object Blob]');
      expect([...new Uint8Array(await data.arrayBuffer())]).toEqual(bytes);
    });

    test('should set .text and .data to body string for text response', () => {
      const headers = { 'Content-Type': 'application/json' };
      const body = '{}';
      const mockPool = mockAgent.get('http://swagger.io');
      mockPool.intercept({ path: '/' }).reply(200, body, { headers });

      return fetch('http://swagger.io')
        .then((_res) =>
          // eslint-disable-line no-undef
          serializeResponse(_res, 'https://swagger.io')
        )
        .then((resSerialize) => {
          expect(resSerialize.data).toBe(resSerialize.text);
          expect(resSerialize.data).toBe(body);
        });
    });

    test('should not parse xml response', () => {
      const headers = { 'Content-Type': 'application/xml' };
      const body = '<Pet><name>cat: with: colon: and: spaces</name></Pet>';
      const mockPool = mockAgent.get('http://swagger.io');
      mockPool.intercept({ path: '/' }).reply(200, body, { headers });

      return fetch('http://swagger.io')
        .then((_res) =>
          // eslint-disable-line no-undef
          serializeResponse(_res, 'https://swagger.io')
        )
        .then((resSerialize) => {
          expect(resSerialize.body).toBe(body);
          expect(resSerialize.parseError).toBeUndefined();
        });
    });
  });

  describe('shouldDownloadAsText', () => {
    test('should return true for json, xml, yaml, and text types', () => {
      const types = [
        'text/x-yaml',
        'application/xml',
        'text/xml',
        'application/json',
        'text/plain',
      ];

      types.forEach((v) => {
        expect(`${v} ${shouldDownloadAsText(v)}`).toEqual(`${v} true`);
      });
    });

    test('should return false for other common types', () => {
      const types = ['application/octet-stream', 'application/x-binary'];

      types.forEach((v) => {
        expect(`${v} ${shouldDownloadAsText(v)}`).toEqual(`${v} false`);
      });
    });

    test('should return true for structured suffixes and parameters', () => {
      const types = [
        'application/problem+json',
        'application/atom+xml',
        'application/json; charset=utf-8',
        'application/json-seq',
        'application/xml-dtd',
      ];

      types.forEach((v) => {
        expect(`${v} ${shouldDownloadAsText(v)}`).toEqual(`${v} true`);
      });
    });

    test('should return false for zip archives of json or xml documents', () => {
      const types = [
        'application/zip',
        'application/vnd.sdmx.data+json-zip;version=1.0.0',
        'application/vnd.sdmx.genericdata+xml-zip;version=2.1',
        'application/vnd.software602.filler.form-xml-zip',
      ];

      types.forEach((v) => {
        expect(`${v} ${shouldDownloadAsText(v)}`).toEqual(`${v} false`);
      });
    });

    test('should fail gracefully when called with no parameters', () => {
      expect(shouldDownloadAsText()).toEqual(false);
    });
  });

  describe('isFile', () => {
    const mockBrowserNavigator = {
      product: 'Gecko',
    };
    const mockReactNativeNavigator = {
      product: 'ReactNative',
    };

    const browserFile = new File(['file'], 'file.txt');
    const browserBlob = new Blob(['blob']);
    const reactNativeFileObject = {
      uri: '/mock/path',
    };

    test('should return true for browser File type', () => {
      expect(isFile(browserFile)).toEqual(true);
    });
    test('should return true for browser File type and browser user agent', () => {
      expect(isFile(browserFile, mockBrowserNavigator)).toEqual(true);
    });
    test('should return false for browser File type and React Native user agent', () => {
      expect(isFile(browserFile, mockReactNativeNavigator)).toEqual(false);
    });

    test('should return true for browser Blob type', () => {
      expect(isFile(browserBlob)).toEqual(true);
    });
    test('should return true for browser Blob type and browser user agent', () => {
      expect(isFile(browserBlob, mockBrowserNavigator)).toEqual(true);
    });
    test('should return false for browser Blob type and React Native user agent', () => {
      expect(isFile(browserBlob, mockReactNativeNavigator)).toEqual(false);
    });

    test('should return true for browser Buffer type', () => {
      expect(isFile(Buffer.from([]))).toEqual(true);
    });
    test('should return true for browser Buffer type and browser user agent', () => {
      expect(isFile(Buffer.from([]), mockBrowserNavigator)).toEqual(true);
    });
    test('should return false for browser Buffer type and React Native user agent', () => {
      expect(isFile(Buffer.from([]), mockReactNativeNavigator)).toEqual(false);
    });

    test('should return false for React Native-like file object', () => {
      expect(isFile(reactNativeFileObject)).toEqual(false);
    });
    test('should return false for React Native-like file object and browser user agent', () => {
      expect(isFile(reactNativeFileObject, mockBrowserNavigator)).toEqual(false);
    });
    test('should return true for React Native-like file object and React Native user agent', () => {
      expect(isFile(reactNativeFileObject, mockReactNativeNavigator)).toEqual(true);
    });

    test('should return false for non-File type and browser user agent', () => {
      expect(isFile(undefined, mockBrowserNavigator)).toEqual(false);
      expect(isFile('', mockBrowserNavigator)).toEqual(false);
      expect(isFile(123, mockBrowserNavigator)).toEqual(false);
      expect(isFile([], mockBrowserNavigator)).toEqual(false);
      expect(isFile({}, mockBrowserNavigator)).toEqual(false);
    });

    test('should return false for non-object type and React Native user agent', () => {
      expect(isFile(undefined, mockReactNativeNavigator)).toEqual(false);
      expect(isFile('', mockReactNativeNavigator)).toEqual(false);
      expect(isFile(123, mockReactNativeNavigator)).toEqual(false);
      expect(isFile([], mockReactNativeNavigator)).toEqual(false);
      expect(isFile({}, mockReactNativeNavigator)).toEqual(false);
    });
  });
});
