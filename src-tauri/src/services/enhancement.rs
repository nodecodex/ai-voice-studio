use super::secrets::{get_provider_secret_internal, has_provider_secret};
use serde::{Deserialize, Serialize};
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EnhancementProvider {
    #[default]
    Local,
    Openrouter,
    Groq,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EnhancementMode {
    Raw,
    #[default]
    GrammarPunctuation,
    Professional,
    Casual,
    Developer,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EnhancementRequest {
    pub raw_text: String,
    pub provider: EnhancementProvider,
    pub mode: EnhancementMode,
    pub model_override: Option<String>,
    pub remove_fillers: bool,
    pub remove_repetitions: bool,
    pub auto_punctuation: bool,
    pub custom_vocabulary: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct EnhancementResult {
    pub raw_text: String,
    pub enhanced_text: String,
    pub provider: EnhancementProvider,
    pub mode: EnhancementMode,
    pub model_used: String,
    pub applied_steps: Vec<String>,
    pub elapsed_ms: f64,
}

#[derive(Debug, Clone, Serialize)]
pub struct ProviderStatusInfo {
    pub id: String,
    pub label: String,
    pub requires_key: bool,
    pub key_configured: bool,
    pub default_model: String,
    pub privacy_note: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct EnhancementOverview {
    pub default_enabled: bool,
    pub providers: Vec<ProviderStatusInfo>,
}

pub fn get_overview() -> EnhancementOverview {
    EnhancementOverview {
        default_enabled: super::ENHANCEMENT_ENABLED_BY_DEFAULT,
        providers: vec![
            ProviderStatusInfo {
                id: "local".to_string(),
                label: "Local Offline Formatter".to_string(),
                requires_key: false,
                key_configured: true,
                default_model: "rule-based-v1".to_string(),
                privacy_note: "100% offline. Text never leaves your machine.".to_string(),
            },
            ProviderStatusInfo {
                id: "openrouter".to_string(),
                label: "OpenRouter API".to_string(),
                requires_key: true,
                key_configured: has_provider_secret("openrouter"),
                default_model: "meta-llama/llama-3.1-8b-instruct:free".to_string(),
                privacy_note: "Key stored in Windows Credential Manager. Sent only when you click Enhance.".to_string(),
            },
            ProviderStatusInfo {
                id: "groq".to_string(),
                label: "Groq API".to_string(),
                requires_key: true,
                key_configured: has_provider_secret("groq"),
                default_model: "llama-3.1-8b-instant".to_string(),
                privacy_note: "Key stored in Windows Credential Manager. Sent only when you click Enhance.".to_string(),
            },
        ],
    }
}

const TECH_TERMS: &[(&str, &str)] = &[
    ("javascript", "JavaScript"),
    ("typescript", "TypeScript"),
    ("reactjs", "React"),
    ("react", "React"),
    ("nextjs", "Next.js"),
    ("next.js", "Next.js"),
    ("nodejs", "Node.js"),
    ("node.js", "Node.js"),
    ("python", "Python"),
    ("rust", "Rust"),
    ("docker", "Docker"),
    ("kubernetes", "Kubernetes"),
    ("aws", "AWS"),
    ("sql", "SQL"),
    ("sqlite", "SQLite"),
    ("api", "API"),
    ("tauri", "Tauri"),
    ("github", "GitHub"),
    ("fastapi", "FastAPI"),
];

fn preserve_tech_casing(word: &str, custom_vocab: &[String]) -> String {
    let leading: String = word
        .chars()
        .take_while(|c| !c.is_alphanumeric() && *c != '.')
        .collect();
    let trailing: String = word
        .chars()
        .rev()
        .take_while(|c| !c.is_alphanumeric())
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect();
    let start = leading.len();
    let end = word.len().saturating_sub(trailing.len());
    if start >= end {
        return word.to_string();
    }
    let core = &word[start..end];
    let lower = core.to_lowercase();

    for custom in custom_vocab {
        let trimmed = custom.trim();
        if !trimmed.is_empty() && trimmed.to_lowercase() == lower {
            return format!("{leading}{trimmed}{trailing}");
        }
    }
    for (needle, canonical) in TECH_TERMS {
        if lower == *needle {
            return format!("{leading}{canonical}{trailing}");
        }
    }
    word.to_string()
}

/// Offline rule-based cleanup preserving original meaning and spoken Hindi/English/Hinglish.
pub fn enhance_locally(req: &EnhancementRequest) -> (String, Vec<String>) {
    if req.mode == EnhancementMode::Raw {
        return (req.raw_text.clone(), vec!["raw_passthrough".to_string()]);
    }

    let mut steps = Vec::new();
    let collapsed = req
        .raw_text
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    if collapsed.is_empty() {
        return (String::new(), vec!["empty".to_string()]);
    }

    let mut words: Vec<String> = collapsed.split(' ').map(|w| w.to_string()).collect();

    if req.remove_fillers {
        let fillers = ["um", "uh", "uhh", "umm", "er", "ah", "hmm"];
        let before = words.len();
        words.retain(|w| {
            let clean = w
                .trim_matches(|c: char| !c.is_alphanumeric())
                .to_lowercase();
            !fillers.contains(&clean.as_str())
        });
        if words.len() < before {
            steps.push("removed_fillers".to_string());
        }
    }

    if req.remove_repetitions && words.len() > 1 {
        let mut deduped: Vec<String> = Vec::with_capacity(words.len());
        let mut removed = false;
        for w in words {
            let norm = w
                .trim_matches(|c: char| !c.is_alphanumeric())
                .to_lowercase();
            let same_as_prev = deduped
                .last()
                .map(|prev| {
                    let prev_norm = prev
                        .trim_matches(|c: char| !c.is_alphanumeric())
                        .to_lowercase();
                    !norm.is_empty() && norm == prev_norm
                })
                .unwrap_or(false);
            if same_as_prev {
                removed = true;
            } else {
                deduped.push(w);
            }
        }
        words = deduped;
        if removed {
            steps.push("removed_repetitions".to_string());
        }
    }

    if matches!(req.mode, EnhancementMode::Developer | EnhancementMode::Professional | EnhancementMode::GrammarPunctuation) {
        words = words
            .into_iter()
            .map(|w| preserve_tech_casing(&w, &req.custom_vocabulary))
            .collect();
        steps.push("preserved_tech_vocabulary".to_string());
    }

    let mut text = words.join(" ");

    if req.auto_punctuation && !text.is_empty() {
        let mut chars = text.chars();
        if let Some(first) = chars.next() {
            if first.is_ascii_lowercase() {
                text = format!("{}{}", first.to_ascii_uppercase(), chars.as_str());
            }
        }
        let ends_punct = text.ends_with('.')
            || text.ends_with('?')
            || text.ends_with('!')
            || text.ends_with('।');
        if !ends_punct {
            text.push('.');
        }
        steps.push("auto_punctuation".to_string());
    }

    (text, steps)
}

fn system_prompt_for_mode(mode: EnhancementMode, custom_vocab: &[String]) -> String {
    let style = match mode {
        EnhancementMode::Raw => "Return the input verbatim.",
        EnhancementMode::GrammarPunctuation => {
            "Fix only punctuation, capitalization, and obvious grammar errors while keeping wording natural."
        }
        EnhancementMode::Professional => {
            "Polish into clear, concise professional prose without changing the original meaning or facts."
        }
        EnhancementMode::Casual => {
            "Keep a natural, friendly conversational tone while cleaning disfluencies and punctuation."
        }
        EnhancementMode::Developer => {
            "Preserve all programming identifiers, CLI flags, APIs, and technical vocabulary exactly (React, TypeScript, Node.js, Rust, AWS, Docker, Kubernetes, SQL, Python, Next.js)."
        }
    };
    let vocab = if custom_vocab.is_empty() {
        String::new()
    } else {
        format!(" Preserve these terms verbatim: {}.", custom_vocab.join(", "))
    };
    format!(
        "You are an editing assistant for dictated transcripts. {style}{vocab} \
CRITICAL: Never translate Hindi to English or English to Hindi; preserve the exact spoken language/script (including Hinglish). \
Do not invent or hallucinate missing words. Return ONLY the cleaned text with no preamble or quotes."
    )
}

pub async fn enhance_text(req: EnhancementRequest) -> Result<EnhancementResult, String> {
    let started = Instant::now();
    let raw_text = req.raw_text.clone();

    if req.mode == EnhancementMode::Raw || req.raw_text.trim().is_empty() {
        return Ok(EnhancementResult {
            enhanced_text: raw_text.clone(),
            raw_text,
            provider: req.provider,
            mode: req.mode,
            model_used: "none".to_string(),
            applied_steps: vec!["raw_passthrough".to_string()],
            elapsed_ms: started.elapsed().as_secs_f64() * 1000.0,
        });
    }

    if req.provider == EnhancementProvider::Local {
        let (enhanced_text, applied_steps) = enhance_locally(&req);
        return Ok(EnhancementResult {
            raw_text,
            enhanced_text,
            provider: EnhancementProvider::Local,
            mode: req.mode,
            model_used: "rule-based-v1".to_string(),
            applied_steps,
            elapsed_ms: started.elapsed().as_secs_f64() * 1000.0,
        });
    }

    let (provider_id, endpoint, default_model) = match req.provider {
        EnhancementProvider::Openrouter => (
            "openrouter",
            "https://openrouter.ai/api/v1/chat/completions",
            "meta-llama/llama-3.1-8b-instruct:free",
        ),
        EnhancementProvider::Groq => (
            "groq",
            "https://api.groq.com/openai/v1/chat/completions",
            "llama-3.1-8b-instant",
        ),
        EnhancementProvider::Local => unreachable!(),
    };

    let api_key = get_provider_secret_internal(provider_id).ok_or_else(|| {
        format!(
            "No API key saved for '{provider_id}' in Windows Credential Manager. Add one above or switch to Local Offline."
        )
    })?;

    let model = req
        .model_override
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(default_model)
        .to_string();

    let sys_prompt = system_prompt_for_mode(req.mode, &req.custom_vocabulary);
    let payload = serde_json::json!({
        "model": model,
        "temperature": 0.1,
        "messages": [
            { "role": "system", "content": sys_prompt },
            { "role": "user", "content": req.raw_text }
        ]
    });

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(25))
        .build()
        .map_err(|e| format!("Failed creating HTTP client: {e}"))?;

    let resp = client
        .post(endpoint)
        .bearer_auth(&api_key)
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("{provider_id} request failed: {e}"))?;

    if !resp.status().is_success() {
        let code = resp.status();
        let body = resp.text().await.unwrap_or_default();
        let snippet: String = body.chars().take(240).collect();
        return Err(format!("{provider_id} returned HTTP {code}: {snippet}"));
    }

    let json = resp
        .json::<serde_json::Value>()
        .await
        .map_err(|e| format!("Invalid JSON response from {provider_id}: {e}"))?;

    let content = json
        .get("choices")
        .and_then(|c| c.as_array())
        .and_then(|arr| arr.first())
        .and_then(|first| first.get("message"))
        .and_then(|m| m.get("content"))
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| format!("{provider_id} response contained no enhanced text."))?;

    Ok(EnhancementResult {
        raw_text,
        enhanced_text: content,
        provider: req.provider,
        mode: req.mode,
        model_used: model,
        applied_steps: vec![format!("{provider_id}_llm_cleanup")],
        elapsed_ms: started.elapsed().as_secs_f64() * 1000.0,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn raw_mode_never_modifies_text() {
        let req = EnhancementRequest {
            raw_text: "um basically mujhe the the react app chahiye".to_string(),
            provider: EnhancementProvider::Local,
            mode: EnhancementMode::Raw,
            model_override: None,
            remove_fillers: true,
            remove_repetitions: true,
            auto_punctuation: true,
            custom_vocabulary: Vec::new(),
        };
        let (out, steps) = enhance_locally(&req);
        assert_eq!(out, req.raw_text);
        assert_eq!(steps, vec!["raw_passthrough"]);
    }

    #[test]
    fn local_developer_mode_cleans_fillers_and_preserves_tech_terms() {
        let req = EnhancementRequest {
            raw_text: "um mujhe ek typescript aur nextjs app banana hai with docker and rust".to_string(),
            provider: EnhancementProvider::Local,
            mode: EnhancementMode::Developer,
            model_override: None,
            remove_fillers: true,
            remove_repetitions: true,
            auto_punctuation: true,
            custom_vocabulary: vec!["AI Voice Studio".to_string()],
        };
        let (out, _) = enhance_locally(&req);
        assert!(out.contains("TypeScript"), "got: {out}");
        assert!(out.contains("Next.js"), "got: {out}");
        assert!(out.contains("Docker"), "got: {out}");
        assert!(out.contains("Rust"), "got: {out}");
        assert!(!out.to_lowercase().starts_with("um "), "got: {out}");
        assert!(out.ends_with('.'));
    }

    #[test]
    fn removes_immediate_repeated_words() {
        let req = EnhancementRequest {
            raw_text: "this is the the real test".to_string(),
            provider: EnhancementProvider::Local,
            mode: EnhancementMode::GrammarPunctuation,
            model_override: None,
            remove_fillers: false,
            remove_repetitions: true,
            auto_punctuation: true,
            custom_vocabulary: Vec::new(),
        };
        let (out, _) = enhance_locally(&req);
        assert_eq!(out, "This is the real test.");
    }
}
