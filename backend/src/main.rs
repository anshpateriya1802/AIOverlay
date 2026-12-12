use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use whisper_rs::{WhisperContext, FullParams, SamplingStrategy};
use std::sync::{Arc, Mutex};

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    println!("SilentGuide Backend: Initializing Audio Pipeline...");

    // 1. Setup Audio Host
    let host = cpal::default_host();
    
    // 2. Select Input Device (User should select BlackHole for loopback)
    let device = host.default_input_device()
        .expect("No input device found. Please ensure BlackHole is installed for loopback.");
    
    println!("Using input device: {}", device.name()?);

    let config = device.default_input_config()?;
    let sample_rate = config.sample_rate().0;
    
    // 3. Audio Buffer
    let audio_data = Arc::new(Mutex::new(Vec::<f32>::new()));
    let audio_data_clone = audio_data.clone();

    // 4. Start Audio Stream
    let stream = device.build_input_stream(
        &config.into(),
        move |data: &[f32], _: &cpal::InputCallbackInfo| {
            let mut buffer = audio_data_clone.lock().unwrap();
            buffer.extend_from_slice(data);
        },
        |err| eprintln!("Audio stream error: {}", err),
        None
    )?;
    stream.play()?;

    // 5. Initialize Whisper (Local STT)
    // Note: User needs to download a model file (e.g., ggml-base.en.bin)
    // let ctx = WhisperContext::new("models/ggml-base.en.bin")?;
    // let mut params = FullParams::new(SamplingStrategy::Greedy { best_of: 1 });
    
    println!("Listening... (Press Ctrl+C to stop)");

    // 6. Processing Loop
    loop {
        tokio::time::sleep(tokio::time::Duration::from_millis(2000)).await;
        
        let mut buffer = audio_data.lock().unwrap();
        if buffer.len() > (sample_rate as usize * 2) {
            // Process buffer with Whisper
            // (Implementation detail: Convert buffer to mono 16kHz if needed)
            println!("Captured {} samples. Ready for STT processing.", buffer.len());
            
            // Clear buffer after processing (or use a sliding window)
            buffer.clear();
        }
    }
}
