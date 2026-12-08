// https://github.com/swagger-api/swagger-client/issues/1116
import { buildRequest } from '../../../src/execute/index.js';

describe('buildRequest - OAS 3.0.x', () => {
  describe('test accept header', () => {
    const spec = {
      openapi: '3.0.4',
      servers: [
        {
          url: 'https://test.com/v1',
        },
      ],
      paths: {
        '/getMultiple': {
          get: {
            operationId: 'getMultiple',
            responses: {
              200: {
                content: {
                  'application/xml': {
                    schema: {
                      type: 'array',
                      items: 'string',
                    },
                  },
                  'application/json': {
                    schema: {
                      type: 'array',
                      items: 'string',
                    },
                  },
                },
              },
              default: {
                description: 'Unexpected error',
                content: {
                  'application/json': {
                    schema: {
                      type: 'array',
                      items: 'string',
                    },
                  },
                },
              },
            },
          },
        },
      },
    };

    test('should generate accept header according to defined responses', () => {
      const req = buildRequest({
        spec,
        operationId: 'getMultiple',
      });

      expect(req).toEqual({
        url: 'https://test.com/v1/getMultiple',
        method: 'GET',
        credentials: 'same-origin',
        headers: {
          accept: 'application/xml, application/json',
        },
      });
    });

    test('should allow to override accept header according to defined responses', () => {
      const req = buildRequest({
        spec,
        operationId: 'getMultiple',
        responseContentType: 'application/xml',
      });

      expect(req).toEqual({
        url: 'https://test.com/v1/getMultiple',
        method: 'GET',
        credentials: 'same-origin',
        headers: {
          accept: 'application/xml',
        },
      });
    });
  });

  describe('given Encoding Object to describe multipart/form-data', () => {
    const spec = {
      openapi: '3.0.4',
      paths: {
        '/upload/': {
          post: {
            tags: ['upload'],
            operationId: 'upload',
            requestBody: {
              required: true,
              content: {
                'multipart/form-data': {
                  schema: {
                    type: 'object',
                    properties: {
                      options: {
                        type: 'object',
                        properties: {
                          some_array: {
                            type: 'array',
                            items: {
                              type: 'string',
                            },
                          },
                          max_bar: {
                            type: 'integer',
                            default: 300,
                          },
                        },
                      },
                    },
                  },
                  encoding: {
                    options: {
                      contentType: 'application/json; charset=utf-8',
                    },
                  },
                },
              },
            },
          },
        },
      },
    };

    test('should attach mime type to appropriate boundaries', async () => {
      const options = {
        some_array: ['string'],
        max_bar: 300,
      };
      const req = buildRequest({
        spec,
        operationId: 'upload',
        requestBody: { options },
      });
      const file = req.formdata.get('options');
      const json = await file.text();

      expect(json).toStrictEqual(JSON.stringify(options));
      expect(file).toBeInstanceOf(File);
      expect(file.valueOf()).toStrictEqual(JSON.stringify(options));
      expect(file.type).toStrictEqual('application/json; charset=utf-8');
    });

    test('should ignore style, explode, and allowReserved when contentType is set in OAS 3.0 multipart/form-data', async () => {
      const encodingDef = {
        contentType: 'application/json',
        style: 'form',
        explode: true,
        allowReserved: true,
      };
      const multipartSpec = {
        openapi: '3.0.1',
        servers: [{ url: 'https://example.com' }],
        paths: {
          '/documents': {
            post: {
              operationId: 'post_documents',
              requestBody: {
                content: {
                  'multipart/form-data': {
                    schema: {
                      type: 'object',
                      properties: {
                        data: {
                          type: 'object',
                          properties: {
                            titel: { type: 'string' },
                          },
                        },
                      },
                    },
                    encoding: {
                      data: encodingDef,
                    },
                  },
                },
              },
            },
          },
        },
      };

      const req = buildRequest({
        spec: multipartSpec,
        operationId: 'post_documents',
        pathName: '/documents',
        method: 'post',
        requestBody: { data: '{"titel":"Example"}' },
        requestContentType: 'multipart/form-data',
      });

      const entries = Array.from(req.formdata);
      expect(entries).toHaveLength(1);
      expect(entries[0][0]).toStrictEqual('data');

      const file = req.formdata.get('data');
      expect(file).toBeInstanceOf(File);
      expect(file.type).toStrictEqual('application/json');
      expect(await file.text()).toStrictEqual('{"titel":"Example"}');

      const bodyText = await new Response(req.body).text();
      expect(bodyText).toContain('name="data"');
      expect(bodyText).toContain('Content-Type: application/json');
      expect(bodyText).toContain('{"titel":"Example"}');
      expect(bodyText).not.toContain('name="titel"');

      // Ensure input spec encoding definition was not mutated
      expect(encodingDef).toEqual({
        contentType: 'application/json',
        style: 'form',
        explode: true,
        allowReserved: true,
      });
    });

    test('should ignore style and explode with contentType when OAS 3.0 multipart requestBody is a JSON string or non-JSON part', async () => {
      const multipartSpec = {
        openapi: '3.0.4',
        paths: {
          '/documents': {
            post: {
              operationId: 'post_documents',
              requestBody: {
                content: {
                  'multipart/form-data': {
                    schema: {
                      type: 'object',
                      properties: {
                        data: {
                          type: 'object',
                          properties: {
                            titel: { type: 'string' },
                          },
                        },
                        xml: {
                          type: 'string',
                        },
                      },
                    },
                    encoding: {
                      data: {
                        contentType: 'application/json',
                        style: 'form',
                        explode: true,
                      },
                      xml: {
                        contentType: 'application/xml',
                        style: 'form',
                        explode: true,
                      },
                    },
                  },
                },
              },
            },
          },
        },
      };

      const req = buildRequest({
        spec: multipartSpec,
        operationId: 'post_documents',
        requestBody: JSON.stringify({
          data: { titel: 'Example' },
          xml: '<doc><titel>Example</titel></doc>',
        }),
        requestContentType: 'multipart/form-data',
      });

      const dataFile = req.formdata.get('data');
      expect(dataFile).toBeInstanceOf(File);
      expect(dataFile.type).toStrictEqual('application/json');
      expect(await dataFile.text()).toStrictEqual('{"titel":"Example"}');

      const xmlFile = req.formdata.get('xml');
      expect(xmlFile).toBeInstanceOf(File);
      expect(xmlFile.type).toStrictEqual('application/xml');
      expect(await xmlFile.text()).toStrictEqual('<doc><titel>Example</titel></doc>');
    });

    test('should preserve style and explode precedence over contentType in OAS 3.1 multipart/form-data', () => {
      const oas31Spec = {
        openapi: '3.1.0',
        paths: {
          '/documents': {
            post: {
              operationId: 'post_documents',
              requestBody: {
                content: {
                  'multipart/form-data': {
                    schema: {
                      type: 'object',
                      properties: {
                        data: {
                          type: 'object',
                          properties: {
                            titel: { type: 'string' },
                          },
                        },
                      },
                    },
                    encoding: {
                      data: {
                        contentType: 'application/json',
                        style: 'form',
                        explode: true,
                      },
                    },
                  },
                },
              },
            },
          },
        },
      };

      const req = buildRequest({
        spec: oas31Spec,
        operationId: 'post_documents',
        requestBody: { data: '{"titel":"Example"}' },
        requestContentType: 'multipart/form-data',
      });

      expect(Array.from(req.formdata)).toEqual([['titel', 'Example']]);
    });
  });

  describe('given Encoding Object to describe application/x-www-form-urlencoded', () => {
    const spec = {
      openapi: '3.0.4',
      paths: {
        '/upload/': {
          post: {
            tags: ['upload'],
            operationId: 'upload',
            requestBody: {
              required: true,
              content: {
                'application/x-www-form-urlencoded': {
                  schema: {
                    type: 'object',
                    properties: {
                      options: {
                        type: 'object',
                        properties: {
                          some_array: {
                            type: 'array',
                            items: {
                              type: 'string',
                            },
                          },
                          max_bar: {
                            type: 'integer',
                            default: 300,
                          },
                        },
                      },
                    },
                  },
                  encoding: {
                    options: {
                      contentType: 'application/json; charset=utf-8',
                    },
                  },
                },
              },
            },
          },
        },
      },
    };

    test('should create proper application/x-www-form-urlencoded request', async () => {
      const options = {
        some_array: ['string'],
        max_bar: 300,
      };
      const req = buildRequest({
        spec,
        operationId: 'upload',
        requestBody: { options },
      });

      expect(req).toEqual({
        url: '/upload/',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        method: 'POST',
        body: 'options=%7B%22some_array%22%3A%5B%22string%22%5D%2C%22max_bar%22%3A300%7D',
      });
    });

    test('should keep style and explode precedence over contentType for application/x-www-form-urlencoded', () => {
      const formSpec = {
        openapi: '3.0.4',
        paths: {
          '/documents': {
            post: {
              operationId: 'post_documents',
              requestBody: {
                content: {
                  'application/x-www-form-urlencoded': {
                    schema: {
                      type: 'object',
                      properties: {
                        data: {
                          type: 'object',
                          properties: {
                            titel: { type: 'string' },
                          },
                        },
                      },
                    },
                    encoding: {
                      data: {
                        contentType: 'application/json',
                        style: 'form',
                        explode: true,
                      },
                    },
                  },
                },
              },
            },
          },
        },
      };

      const req = buildRequest({
        spec: formSpec,
        operationId: 'post_documents',
        requestBody: { data: '{"titel":"Example"}' },
        requestContentType: 'application/x-www-form-urlencoded',
      });

      expect(req).toEqual({
        url: '/documents',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        method: 'POST',
        body: 'titel=Example',
      });
    });
  });
});
