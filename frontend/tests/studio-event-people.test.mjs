import test from "node:test";
import assert from "node:assert/strict";
import { EVENT_TYPES, suggestedEventPeopleRoles } from "../lib/studio-event-people.ts";

test("every selectable event type has a nonempty unique set of role suggestions", () => {
  for (const [id, label] of EVENT_TYPES) {
    const roles = suggestedEventPeopleRoles(id);
    assert.ok(roles.length >= 4, id);
    assert.equal(new Set(roles).size, roles.length, id);
    assert.deepEqual(suggestedEventPeopleRoles(label), roles, label);
  }
});

test("non-wedding events suggest relevant roles, never wedding-specific people", () => {
  const expected = [
    ["corporate-event", ["Organizer", "Company Representative", "Speaker"]],
    ["product-photography", ["Brand Representative", "Product Manager", "Model"]],
    ["portrait", ["Client", "Portrait Subject", "Model"]],
    ["family", ["Parent / Guardian", "Child", "Family Member"]],
    ["commercial", ["Art Director", "Agency Representative"]],
    ["meeting", ["Client", "Attendee"]],
    ["event", ["Host", "Guest of Honor"]],
    ["personal", ["Client", "Subject"]],
    ["other", ["Client", "Primary Contact"]],
  ];
  for (const [type, required] of expected) {
    const roles = suggestedEventPeopleRoles(type);
    for (const role of required) assert.ok(roles.includes(role), type + ": " + role);
    assert.ok(!roles.includes("Groom") && !roles.includes("Bride"), type);
  }
});

test("wedding and baptism retain their own distinct suggestions", () => {
  const wedding = suggestedEventPeopleRoles("Wedding");
  assert.ok(wedding.includes("Groom") && wedding.includes("Bride") && wedding.includes("Partner"));
  const baptism = suggestedEventPeopleRoles("Baptism");
  assert.ok(baptism.includes("Child") && baptism.includes("Godparent"));
  assert.ok(!baptism.includes("Bride"));
  const both = suggestedEventPeopleRoles("Wedding & Baptism");
  for (const role of ["Bride", "Groom", "Child", "Godparent"]) assert.ok(both.includes(role));
  assert.ok(suggestedEventPeopleRoles("Civil Wedding").includes("Witness"));
});

test("custom and older event labels receive useful presets or safe generic roles", () => {
  for (const [type, role] of [["Family Photography", "Family Member"], [" Birthday Party ", "Birthday Celebrant"], ["Graduation", "Graduate"], ["Sports Event", "Athlete"], ["Conference", "Speaker"], ["Newborn Photography", "Baby"], ["Custom Event", "Primary Contact"], ["", "Client"], ["constructor", "Client"]]) {
    assert.ok(suggestedEventPeopleRoles(type).includes(role), type);
  }
});

test("suggestions are independent and cannot be accidentally mutated across events", () => {
  suggestedEventPeopleRoles("family").push("New role");
  assert.ok(!suggestedEventPeopleRoles("family").includes("New role"));
});
