// Seed new categories without changing content or reviews on existing volumes.
const categoryEvents = [
    {
        eventId: 305,
        description: "A local soccer match between the Valley Falcons and the San Fernando Comets.",
        tags: ["Sports", "Outdoor"],
        ageRestriction: 0,
        sport: "Soccer",
        teams: ["Valley Falcons", "San Fernando Comets"],
        schedule: [
            {time: "13:30", session: "Gates open", room: "Main entrance"},
            {time: "14:00", session: "Kickoff", room: "Main field"},
        ],
        reviews: [],
    },
    {
        eventId: 405,
        description: "Tour campus and meet faculty and student organizations.",
        tags: ["Campus", "Open House"],
        ageRestriction: 0,
        hostOrganization: "Campus Admissions",
        audience: ["Prospective students", "Families"],
        schedule: [{time: "10:30", session: "Campus tour", room: "Welcome desk"}],
        reviews: [],
    },
    {
        eventId: 505,
        description: "Make an original relief print with guidance from local artists.",
        tags: ["Art", "Hands-on"],
        ageRestriction: 12,
        skillLevel: "Beginner",
        equipmentProvided: true,
        schedule: [
            {time: "11:00", session: "Tool and ink demonstration", room: "Print studio"},
            {time: "11:30", session: "Open printing", room: "Print studio"},
        ],
        reviews: [],
    },
    {
        eventId: 605,
        description: "Plant and tend a shared neighborhood garden with local volunteers.",
        tags: ["Volunteering", "Outdoor"],
        ageRestriction: 0,
        hostOrganization: "Laurel Garden Collective",
        audience: ["Neighbors", "Families"],
        schedule: [{time: "09:00", session: "Volunteer check-in", room: "Garden gate"}],
        reviews: [],
    },
];

db.event_content.bulkWrite(categoryEvents.map(event => ({
    updateOne: {
        filter: {eventId: event.eventId},
        update: {$setOnInsert: event},
        upsert: true,
    },
})));
