const test = require('node:test');
const assert = require('node:assert/strict');
const { resources, forms } = require('../shared/validation');

test('every resource has a table name and at least one field', () => {
  for (const [kind, definition] of Object.entries(resources)) {
    assert.match(definition.table, /^[a-z_][a-z0-9_]*$/i, kind);
    assert.ok(Array.isArray(definition.fields) && definition.fields.length > 0, kind);
  }
});

test('resource field names are unique within each resource', () => {
  for (const [kind, definition] of Object.entries(resources)) {
    const names = definition.fields.map(field => field.name);
    assert.equal(new Set(names).size, names.length, kind);
  }
});

test('resource database column mappings are unique within each resource', () => {
  for (const [kind, definition] of Object.entries(resources)) {
    const columns = definition.fields.map(field => field.column || field.name);
    assert.equal(new Set(columns).size, columns.length, kind);
  }
});

test('select fields define non-empty unique option values', () => {
  for (const [kind, definition] of Object.entries(resources)) {
    for (const field of definition.fields.filter(item => item.type === 'select')) {
      assert.ok(Array.isArray(field.options) && field.options.length > 0, `${kind}.${field.name}`);
      assert.ok(field.options.every(option => typeof option === 'string' && option.length > 0));
      assert.equal(new Set(field.options).size, field.options.length, `${kind}.${field.name}`);
    }
  }
});

test('account forms are arrays with unique field names', () => {
  for (const [formName, fields] of Object.entries(forms)) {
    assert.ok(Array.isArray(fields) && fields.length > 0, formName);
    const names = fields.map(field => field.name);
    assert.equal(new Set(names).size, names.length, formName);
  }
});
