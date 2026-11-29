db.event_content.insertMany([
    {
        eventId: 105,
        description: "Talks and workshops on applied AI and data science.",
        tags: ["AI", "Data Science", "Machine Learning"],
        speakers: [
            { name: "Maria Chen", organization: "TechAI", topics: ["Generative AI", "RAG"] },
            { name: "Evan Brooks", organization: "Valley Analytics", topics: ["Model Evaluation"] }
        ],
        schedule: [
            { time: "09:00", session: "Opening Keynote", room: "Grand Ballroom" },
            { time: "13:30", session: "Model Evaluation Workshop", room: "Lab A" }
        ],
        reviews: [
            { userId: 201, rating: 5, comment: "The model evaluation workshop was excellent." },
            { userId: 202, rating: 3, comment: "A useful program with long breaks between sessions." }
        ]
    },
    {
        eventId: 106,
        description: "Practical sessions on open source tooling and cloud infrastructure.",
        tags: ["Open Source", "Cloud", "DevOps"],
        speakers: [
            { name: "Maria Chen", organization: "TechAI", topics: ["Open Source Models"] },
            { name: "Priya Shah", organization: "Open Cloud Lab", topics: ["Kubernetes", "DevOps"] }
        ],
        schedule: [
            { time: "09:00", session: "Open Source Models", room: "Grand Ballroom" },
            { time: "14:00", session: "Kubernetes Lab", room: "Lab B" }
        ],
        reviews: [
            { userId: 202, rating: 4, comment: "The hands-on lab helped me understand deployments." }
        ]
    },
    {
        eventId: 205,
        description: "An evening of local rock and alternative acts.",
        tags: ["Live Music", "Local Artists"],
        performers: ["Valley Echo", "The Northridge Set"],
        genres: ["Rock", "Alternative"],
        ageRestriction: 18,
        reviews: [
            { userId: 203, rating: 5, comment: "Great sound and a strong opening set." },
            { userId: 204, rating: 2, comment: "Entry took longer than expected." }
        ]
    },
    {
        eventId: 206,
        description: "Afternoon jazz performances at an outdoor amphitheater.",
        tags: ["Live Music", "Outdoor"],
        performers: ["Mission Jazz Quartet", "Valley Brass Collective"],
        genres: ["Jazz"],
        ageRestriction: 0,
        reviews: []
    }
]);
