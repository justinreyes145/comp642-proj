// Keep the built-in definitions in MongoDB alongside newly created categories.
const definitions = [
    ["concert", "Concert", ["genres", "performers"]],
    ["conference", "Conference", ["speakers"]],
    ["sporting event", "Sporting event", ["sport", "teams"]],
    ["workshop", "Workshop", ["skillLevel", "equipmentProvided"]],
    ["university event", "University event", ["hostOrganization", "audience"]],
    ["community event", "Community event", ["hostOrganization", "audience"]],
];

db.event_categories.bulkWrite(definitions.map(([key, name, contentFields]) => ({
    updateOne: {
        filter: {_id: key},
        update: {$setOnInsert: {name, content_fields: contentFields, fields: []}},
        upsert: true,
    },
})));
