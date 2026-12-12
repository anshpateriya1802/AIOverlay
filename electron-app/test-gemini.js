const key = 'AIzaSyCaJ-yWJ-fS7YzmACYDvGuyh5o8GTkWvzA';

async function listModels() {
    console.log("Fetching available models for your API key...");
    try {
        const response = await fetch(`https://generativelanguage.googleapis.com/v1/models?key=${key}`);
        const data = await response.json();
        
        if (data.models) {
            console.log("AVAILABLE MODELS:");
            data.models.forEach(m => {
                console.log(`- ${m.name} (Supports: ${m.supportedGenerationMethods.join(', ')})`);
            });
        } else {
            console.log("No models found. Response:", JSON.stringify(data));
        }
    } catch (e) {
        console.error("Failed to list models:", e.message);
    }
}

listModels();
