import { test } from "node:test";
import assert from "node:assert/strict";
import { slugify } from "../src/slugify.mjs";

test("lowercases ASCII text", () => {
  assert.equal(slugify("Hello"), "hello");
});

test("replaces spaces with a single dash", () => {
  assert.equal(slugify("Hello World"), "hello-world");
});

test("leaves an already slugged string alone", () => {
  assert.equal(slugify("hello-world"), "hello-world");
});

test("handles an empty string", () => {
  assert.equal(slugify(""), "");
});
