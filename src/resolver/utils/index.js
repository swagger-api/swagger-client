import { ACCEPT_HEADER_VALUE_FOR_DOCUMENTS } from '../../constants.js';
import { isNumberReviver } from '../../helpers/number-text.js';

// eslint-disable-next-line import/prefer-default-export
export function makeFetchJSON(http, opts = {}) {
  const { requestInterceptor, responseInterceptor } = opts;
  // Set credentials with 'http.withCredentials' value
  const credentials = http.withCredentials ? 'include' : 'same-origin';
  // `numberReviver` per call (specmap's getDoc) or per fetcher
  return (docPath, { numberReviver = opts.numberReviver } = {}) =>
    http({
      url: docPath,
      loadSpec: true,
      ...(isNumberReviver(numberReviver) ? { numberReviver } : {}),
      requestInterceptor,
      responseInterceptor,
      headers: {
        Accept: ACCEPT_HEADER_VALUE_FOR_DOCUMENTS,
      },
      credentials,
    }).then((res) => res.body);
}
