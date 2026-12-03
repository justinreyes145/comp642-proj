const categoryContent = new Map([
    ["concert", ["genres", "performers"]],
    ["conference", ["speakers"]],
    ["sporting event", ["sport", "teams"]],
    ["workshop", ["skillLevel", "equipmentProvided"]],
    ["university event", ["hostOrganization", "audience"]],
    ["community event", ["hostOrganization", "audience"]],
]);

const eventContentFields = {
    genres: {
        label: "Genres", type: "list", filters: [
            {name: "genre", label: "Concert genre", options: "/genres"},
            {name: "tag_or_genre", label: "Match either tag or genre", type: "checkbox"},
        ],
    },
    performers: {
        label: "Performers", type: "list",
        filters: [{name: "performer", label: "Performer", options: "/event-filter-options/performer"}],
    },
    speakers: {
        label: "Speakers", type: "rows", singular: "speaker",
        columns: [
            {name: "name", label: "Speaker name", required: true},
            {name: "organization", label: "Speaker organization"},
            {name: "topics", label: "Topics", type: "list"},
        ],
        filters: [
            {name: "speaker", label: "Speaker", options: "/speakers"},
            {name: "speaker_organization", label: "Speaker organization"},
            {name: "speaker_topic", label: "Speaker topic"},
        ],
    },
    sport: {label: "Sport", filters: [{name: "sport", label: "Sport", options: "/event-filter-options/sport"}]},
    teams: {
        label: "Teams", type: "list",
        filters: [{name: "team", label: "Team", options: "/event-filter-options/team"}],
    },
    skillLevel: {
        label: "Skill level",
        filters: [{name: "skill_level", label: "Skill level", options: "/event-filter-options/skill_level"}],
    },
    equipmentProvided: {
        label: "Equipment provided", type: "boolean",
        filters: [{name: "equipment_provided", label: "Equipment provided", type: "boolean"}],
    },
    hostOrganization: {
        label: "Host organization",
        filters: [{name: "host_organization", label: "Host organization", options: "/event-filter-options/host_organization"}],
    },
    audience: {
        label: "Audience", type: "list",
        filters: [{name: "audience", label: "Audience", options: "/event-filter-options/audience"}],
    },
    schedule: {
        label: "Schedule", type: "rows", singular: "schedule entry",
        columns: [
            {name: "time", label: "Time", length: 40, required: true},
            {name: "session", label: "Activity", length: 160, required: true},
            {name: "room", label: "Location"},
        ],
    },
    ageRestriction: {label: "Minimum age", type: "age"},
};

// Match category names consistently with the case-insensitive SQL filter.
function categoryKey(category) {
    return category.trim().toLowerCase();
}

// Display a category label while retaining its stored value in the form.
function categoryLabel(category) {
    return category ? category[0].toUpperCase() + category.slice(1) : "";
}

// Get the names of optional content fields for a category.
function categoryFieldNames(category) {
    return categoryContent.get(categoryKey(category)) || [];
}
