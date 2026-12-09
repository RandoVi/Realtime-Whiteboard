import "reflect-metadata";
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Model } from "mongoose";
import { BoardRepository } from "./BoardRepository";
import type { BoardDocument } from "../schemas/BoardSchema";
import { ObjectManager } from "../../../managers/ObjectManager";
import type { BoardObject } from "../schemas/BoardObjectSchema";

const object = (id: string): BoardObject => ({
    id, type: "rectangle", x: 0, y: 0, width: 100, height: 50,
    rotation: 0, fill: "#ffffff", stroke: "#000000", strokeWidth: 2,
});

test("server object order inserts a new background before its target", () => {
    const manager = ObjectManager.fromPersistence([object("older"), object("label")]);
    manager.create(object("background"), "label");
    assert.deepEqual(manager.getAll().map(item => item.id), ["older", "background", "label"]);
});

test("Mongo create uses the same insertion position", async () => {
    let operations: unknown;
    const model = { bulkWrite: async (value: unknown) => {
        operations = value;
        return { matchedCount: 1, modifiedCount: 1 };
    } } as Model<BoardDocument>;
    const repository = new BoardRepository(model);
    await repository.saveManyCreatedObjects([{
        type: "create", boardId: "board", object: object("background"), position: 1,
    }]);
    assert.deepEqual((operations as Array<{ updateOne: { update: { $push: unknown } } }>)[0]?.updateOne.update.$push, {
        objects: { $each: [object("background")], $position: 1 },
    });
});

test("an accepted AI batch persists its object list in one Mongo update", async () => {
    let operations: unknown;
    const model = { bulkWrite: async (value: unknown) => {
        operations = value;
        return { matchedCount: 1, modifiedCount: 1 };
    } } as Model<BoardDocument>;
    const repository = new BoardRepository(model);
    const objects = [object("first"), object("second")];
    await repository.saveManyObjectSnapshots([{ boardId: "board", objects }]);
    assert.deepEqual(operations, [{ updateOne: {
        filter: { id: "board" },
        update: { $set: { objects }, $inc: { version: 1 } },
    } }]);
});
