// One explicit OpenAPI contract for the web client; no legacy routes or generated annotations.
type ObjectSchema = Record<string, any>;
const id = { type: 'string', pattern: '^[a-fA-F0-9]{24}$', example: '507f1f77bcf86cd799439011' };
const date = { type: 'string', format: 'date-time' };
const nullableId = { ...id, nullable: true };
const text = (maxLength = 120) => ({ type: 'string', minLength: 1, maxLength });
const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const object = (properties: ObjectSchema, required: string[] = []): ObjectSchema => ({ type: 'object', additionalProperties: false, properties, ...(required.length ? { required } : {}) });
const timestamps = { _id: id, createdAt: date, updatedAt: date };
const categoryInput = { name: text() };
const productInput = { name: text(), unit: text(30), categoryId: nullableId, isPopular: { type: 'boolean', default: false } };
const shoppingInput = { productId: id, quantity: { type: 'number', minimum: 0.001, maximum: 1000000, multipleOf: 0.001, default: 1 }, notes: { type: 'string', maxLength: 2000 }, assignedTo: nullableId };
const taskInput = { title: text(200), notes: { type: 'string', maxLength: 2000 }, assignedTo: nullableId, dueAt: { ...date, nullable: true } };
const schemas: ObjectSchema = {
  Error: object({ error: object({ code: { type: 'string' }, message: { type: 'string' }, details: { type: 'array', items: object({ field: { type: 'string' }, message: { type: 'string' } }) } }, ['code', 'message']) }, ['error']),
  Pagination: object({ page: { type: 'integer' }, limit: { type: 'integer' }, total: { type: 'integer' }, totalPages: { type: 'integer' } }),
  User: object({ ...timestamps, email: { type: 'string', format: 'email' }, name: { type: 'string' }, picture: { type: 'string', nullable: true } }),
  Member: object({ ...timestamps, name: { type: 'string' }, picture: { type: 'string', nullable: true } }),
  Family: object({ ...timestamps, name: text(), ownerId: id, members: { type: 'array', items: id }, inviteExpiresAt: { ...date, nullable: true } }),
  FamilyDetails: object({ ...timestamps, name: text(), ownerId: id, members: { type: 'array', items: ref('Member') }, inviteExpiresAt: { ...date, nullable: true } }),
  Category: object({ ...timestamps, familyId: id, ...categoryInput }),
  Product: object({ ...timestamps, familyId: id, ...productInput }),
  ShoppingItem: object({ ...timestamps, familyId: id, ...shoppingInput, addedBy: id, purchasedBy: nullableId, purchasedAt: { ...date, nullable: true } }),
  Task: object({ ...timestamps, familyId: id, ...taskInput, addedBy: id, completedBy: nullableId, completedAt: { ...date, nullable: true } }),
  Login: object({ user: ref('User'), csrfToken: { type: 'string' }, expiresAt: date }),
  Csrf: object({ csrfToken: { type: 'string' } }),
  Invitation: object({ token: { type: 'string' }, url: { type: 'string', format: 'uri' }, expiresAt: date }),
  InvitationPreview: object({ familyId: id, name: text(), expiresAt: date }),
};
const exampleId = '507f1f77bcf86cd799439011', familyId = '507f1f77bcf86cd799439012';
const stamp = { _id: exampleId, createdAt: '2026-11-30T10:00:00.000Z', updatedAt: '2026-11-30T10:00:00.000Z' };
const examples: ObjectSchema = {
  User: { ...stamp, email: 'olena@gmail.com', name: 'Олена', picture: null },
  Member: { ...stamp, name: 'Олена', picture: null },
  Family: { ...stamp, _id: familyId, name: 'Наша родина', ownerId: exampleId, members: [exampleId], inviteExpiresAt: null },
  Category: { ...stamp, familyId, name: 'Продукти' },
  Product: { ...stamp, familyId, name: 'Молоко', unit: 'л', categoryId: exampleId, isPopular: true },
  ShoppingItem: { ...stamp, familyId, productId: exampleId, quantity: 2, notes: '', addedBy: exampleId, assignedTo: null, purchasedBy: null, purchasedAt: null },
  Task: { ...stamp, familyId, title: 'Замінити шини', notes: '', dueAt: null, assignedTo: null, addedBy: exampleId, completedBy: null, completedAt: null },
  Csrf: { csrfToken: 'a'.repeat(64) },
  Invitation: { token: 'b'.repeat(64), url: `https://app.example.com/join#token=${'b'.repeat(64)}`, expiresAt: '2026-12-07T10:00:00.000Z' },
  InvitationPreview: { familyId, name: 'Наша родина', expiresAt: '2026-12-07T10:00:00.000Z' },
};
examples.FamilyDetails = { ...examples.Family, members: [examples.Member] };
examples.Login = { user: examples.User, csrfToken: 'a'.repeat(64), expiresAt: '2026-12-30T10:00:00.000Z' };
const paths: ObjectSchema = {};
const errors: Record<string, [string, string]> = {
  '400': ['VALIDATION_ERROR', 'Request validation failed'], '401': ['UNAUTHENTICATED', 'Session has expired or was revoked'],
  '403': ['OWNER_REQUIRED', 'Only the family owner can perform this action'], '404': ['RECORD_NOT_FOUND', 'Record not found in this family'],
  '409': ['CONFLICT', 'A record with this unique value already exists'], '413': ['PAYLOAD_TOO_LARGE', 'JSON body exceeds 32 KB'], '500': ['INTERNAL_ERROR', 'An unexpected error occurred'],
};
const json = (schema: ObjectSchema, example: unknown) => ({ 'application/json': { schema, example } });
function operation(path: string, method: string, summary: string, options: { schema?: string; body?: ObjectSchema; inputExample?: unknown; list?: boolean; status?: number; description?: string; query?: ObjectSchema; public?: boolean } = {}) {
  const parameters: ObjectSchema[] = [...path.matchAll(/\{(\w+)\}/g)].map(([, name]) => ({ name, in: 'path', required: true, schema: name === 'token' ? { type: 'string', pattern: '^[a-f0-9]{64}$' } : id }));
  if (options.list) {
    parameters.push({ name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100000, default: 1 } }, { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 50 } });
  }
  for (const [name, schema] of Object.entries(options.query || {})) parameters.push({ name, in: 'query', schema });
  if (!options.public && !['get', 'head'].includes(method)) parameters.push({ name: 'X-CSRF-Token', in: 'header', required: true, schema: { type: 'string' }, description: 'From login or GET /api/auth/csrf; send with the session cookie.' });
  if (path === '/api/auth/google') parameters.push({ name: 'X-Requested-With', in: 'header', required: true, schema: { type: 'string', enum: ['we-do-web'] } });
  const status = options.status || 200;
  const successSchema = options.list ? object({ data: { type: 'array', items: ref(options.schema!) }, pagination: ref('Pagination') }) : object({ data: ref(options.schema!) });
  const example = options.list ? { data: [examples[options.schema!]], pagination: { page: 1, limit: 50, total: 1, totalPages: 1 } } : { data: examples[options.schema!] };
  const responses: ObjectSchema = { [status]: status === 204 ? { description: 'Deleted successfully; no response body' } : { description: 'Success', content: json(successSchema, example) } };
  for (const [code, [errorCode, message]] of Object.entries(errors)) responses[code] = { description: message, content: json(ref('Error'), { error: { code: errorCode, message, ...(code === '400' ? { details: [{ field: 'body.name', message: '"name" is required' }] } : {}) } }) };
  paths[path] ??= {};
  paths[path][method] = { tags: [path.includes('/auth/') ? 'Auth' : path.includes('invitation') ? 'Invitations' : path.includes('shopping-items') ? 'Shopping' : path.includes('products') ? 'Products' : path.includes('categories') ? 'Categories' : path.includes('tasks') ? 'Tasks' : 'Families'], summary, description: options.description, security: options.public ? [] : [{ sessionCookie: [] }], parameters, responses,
    ...(options.body ? { requestBody: { required: true, content: json(options.body, options.inputExample) } } : {}) };
}
operation('/api/auth/google', 'post', 'Sign in or create an account using Google', { public: true, schema: 'Login', body: object({ credential: { type: 'string', maxLength: 16384 } }, ['credential']), inputExample: { credential: '<Google Identity Services credential>' }, description: 'Browser callback flow: send Google ID token as JSON, Origin matching CORS_ORIGINS, X-Requested-With: we-do-web and credentials: include. Verifies Google signature/audience/issuer/expiry and verified email. Creates a 30-day opaque HTTP-only cookie. No passwords, JWT refresh or Google client secret. 401 INVALID_GOOGLE_TOKEN on failed verification; 403 ORIGIN_NOT_ALLOWED/BROWSER_HEADER_REQUIRED on invalid browser headers.' });
operation('/api/auth/me', 'get', 'Current Google profile', { schema: 'User' });
operation('/api/auth/csrf', 'get', 'Recover the current session CSRF token after reload', { schema: 'Csrf' });
operation('/api/auth/logout', 'post', 'Revoke this browser session and clear its cookie', { status: 204 });
operation('/api/families', 'get', 'List my families', { schema: 'Family', list: true });
operation('/api/families', 'post', 'Create family; current user becomes owner and member', { schema: 'Family', status: 201, body: object({ name: text() }, ['name']), inputExample: { name: 'Наша родина' } });
operation('/api/families/{familyId}', 'get', 'Family with member profiles', { schema: 'FamilyDetails' });
operation('/api/families/{familyId}', 'patch', 'Rename family (owner)', { schema: 'Family', body: object({ name: text() }, ['name']), inputExample: { name: 'Наша родина' } });
operation('/api/families/{familyId}', 'delete', 'Delete family and all its records (owner)', { status: 204 });
operation('/api/families/{familyId}/members', 'get', 'List member profiles (no emails)', { schema: 'Member' });
// Members is an unpaginated bounded-by-family array.
paths['/api/families/{familyId}/members'].get.responses['200'].content = json(object({ data: { type: 'array', items: ref('Member') } }), { data: [examples.Member] });
operation('/api/families/{familyId}/owner', 'patch', 'Transfer ownership to a current member (owner)', { schema: 'Family', body: object({ ownerId: id }, ['ownerId']), inputExample: { ownerId: exampleId } });
operation('/api/families/{familyId}/members/{userId}', 'delete', 'Remove member (owner), or leave yourself', { status: 204, description: 'Owner cannot leave or remove themselves (409 OWNER_CANNOT_LEAVE). Transfer ownership or delete the family. Clears assignments; historical addedBy/purchasedBy/completedBy references remain.' });
operation('/api/families/{familyId}/invitation', 'post', 'Create/rotate the family invitation (owner)', { schema: 'Invitation', status: 201, body: object({ expiresInDays: { type: 'integer', minimum: 1, maximum: 30, default: 7 } }), inputExample: { expiresInDays: 7 }, description: 'Reusable link for multiple members. Replaces the previous invitation. Only the token hash is stored; raw token returned once. Frontend /join reads #token and retains it through Google login, then explicitly POSTs acceptance.' });
operation('/api/families/{familyId}/invitation', 'delete', 'Revoke family invitation (owner)', { status: 204 });
operation('/api/invitations/{token}', 'get', 'Preview invitation (signed in)', { schema: 'InvitationPreview' });
operation('/api/invitations/{token}/accept', 'post', 'Join family with invitation (signed in)', { schema: 'Family', description: 'Idempotent for existing members. Invalid, expired or revoked invitations return 404 INVITATION_NOT_FOUND. Opening a URL alone never changes membership.' });
for (const [resource, schema, input, required, inputExample] of [
  ['categories', 'Category', categoryInput, ['name'], { name: 'Продукти' }],
  ['products', 'Product', productInput, ['name', 'unit'], { name: 'Молоко', unit: 'л', categoryId: exampleId, isPopular: true }],
  ['shopping-items', 'ShoppingItem', shoppingInput, ['productId'], { productId: exampleId, quantity: 2 }],
  ['tasks', 'Task', taskInput, ['title'], { title: 'Замінити шини', assignedTo: null }],
] as [string, string, ObjectSchema, string[], ObjectSchema][]) {
  const path = `/api/families/{familyId}/${resource}`;
  operation(path, 'get', `List ${resource}`, { schema, list: true, query: resource === 'products' ? { categoryId: id, isPopular: { type: 'boolean' } } : resource === 'shopping-items' ? { purchased: { type: 'boolean' } } : resource === 'tasks' ? { completed: { type: 'boolean' } } : {}, description: 'Newest first (createdAt, then _id). ID references are resolved through product/category detail and family members. Membership required on every operation. Pagination counts may change with concurrent edits.' });
  operation(path, 'post', `Create ${resource}`, { schema, status: 201, body: object(input, required), inputExample, description: 'Server sets familyId, addedBy and timestamps. categoryId/productId must belong to this family; assignedTo must be a current member. Unknown fields are rejected.' });
  operation(`${path}/{id}`, 'get', `Get ${resource} record`, { schema });
  operation(`${path}/{id}`, 'patch', `Update ${resource} record`, { schema, body: { ...object(input), minProperties: 1 }, inputExample, description: 'Partial update with at least one field. Explicit null clears optional references/dueAt; empty notes clears notes. Attribution and state fields are immutable here.' });
  operation(`${path}/{id}`, 'delete', `Delete ${resource} record`, { status: 204, description: resource === 'categories' ? '409 CATEGORY_IN_USE while products reference this category. Reassign or clear product.categoryId first.' : resource === 'products' ? '409 PRODUCT_IN_USE while shopping items reference this product. Remove referencing items first.' : undefined });
}
operation('/api/families/{familyId}/shopping-items/{id}/purchase', 'patch', 'Mark purchased or undo purchase', { schema: 'ShoppingItem', body: object({ purchased: { type: 'boolean' } }, ['purchased']), inputExample: { purchased: true }, description: 'true sets purchasedBy to the current user and purchasedAt to server time. Repeated true keeps original buyer/time. false clears both to null. purchasedBy === null means still needed; there is no independent isPurchased flag.' });
operation('/api/families/{familyId}/tasks/{id}/completion', 'patch', 'Complete or reopen task', { schema: 'Task', body: object({ completed: { type: 'boolean' } }, ['completed']), inputExample: { completed: true }, description: 'true sets completedBy/current user and completedAt/server time. Repeated true preserves attribution. false clears both to null.' });
operation('/api/invitations/{token}', 'get', 'Preview an invitation after Google sign-in', { schema: 'InvitationPreview', description: 'Returns only family name/id and expiry. 404 INVITATION_NOT_FOUND for invalid, expired or revoked links.' });
operation('/api/invitations/{token}/accept', 'post', 'Join the invited family', { schema: 'Family', description: 'Requires Google session and CSRF header. Atomic, idempotent membership insertion. No duplicate membership on repeated acceptance. 404 INVITATION_NOT_FOUND for invalid, expired or revoked links.' });

// Match action examples to the requested true state.
paths['/api/families/{familyId}/shopping-items/{id}/purchase'].patch.responses['200'].content['application/json'].example = { data: { ...examples.ShoppingItem, purchasedBy: exampleId, purchasedAt: stamp.updatedAt } };
paths['/api/families/{familyId}/tasks/{id}/completion'].patch.responses['200'].content['application/json'].example = { data: { ...examples.Task, completedBy: exampleId, completedAt: stamp.updatedAt } };
paths['/health'] = { get: { tags: ['System'], summary: 'Process liveness (does not query MongoDB)', security: [], responses: { '200': { description: 'Alive', content: json(object({ data: object({ status: { type: 'string' } }) }), { data: { status: 'ok' } }) } } } };
export const swaggerSpec = {
  openapi: '3.0.3', info: { title: 'We Do Family API', version: '2.0.0', description: 'Google-only authentication, families, invitations, product catalog, shopping and tasks. All API responses use {data}; errors use {error:{code,message,details?}}. All models have MongoDB timestamps. Use credentials: include; mutations require X-CSRF-Token. Swagger Try it out must be opened on an allowed Origin, and X-CSRF-Token copied from login or /auth/csrf. Cookie name: session locally, __Host-session in production. MongoDB replica set/Atlas is required for transactional integrity. Legacy auth/cars/news routes are removed.' },
  servers: [{ url: '/' }], components: { securitySchemes: { sessionCookie: { type: 'apiKey', in: 'cookie', name: '__Host-session', description: 'HTTP-only; set by /api/auth/google. In development the cookie is named session. Browser sends automatically; do not set it from JavaScript.' } }, schemas }, paths,
};
