#!/bin/sh
# Set up everything the crew needs, without paying for anything.
#   sh scripts/bootstrap.sh
set -eu

echo "1/4 Node"
node --version

echo "2/4 Omega packages"
npm install --no-audit --no-fund --ignore-scripts

echo "3/4 Tirion (Sonar's coding agent, signed installer)"
if command -v tirion >/dev/null 2>&1; then
  echo "   tirion already installed: $(tirion --version)"
else
  curl -fsSL --proto '=https' --tlsv1.2 https://raw.githubusercontent.com/tirioncode/tirion/main/install.sh | sh -s -- --no-app --no-shell-update --quit-app
fi

echo "4/4 A free local model for Tirion and for the agents (optional)"
cat <<'NOTE'
   The crew runs keyless by default (deterministic stand-in models), so this step
   is only needed if you want a live model. On a machine with a GPU or more RAM:
     curl -fsSL https://ollama.com/install.sh | sh
     ollama pull qwen2.5:0.5b
     export OMEGA_LIVE_MODEL=openai-compatible:qwen2.5:0.5b
     export OPENAI_COMPATIBLE_BASE_URL=http://127.0.0.1:11434/v1
   For Tirion, point its Build role at the same local model:
     [provider_profiles.ollama.authentication]
     primary = { source = "none" }
     [model_profiles.local-small]
     provider_profile = "ollama"
     base_model = "qwen2.5:0.5b"
     [roles]
     build = "local-small"
NOTE

echo "Done. Start a night with: npm run shift"
