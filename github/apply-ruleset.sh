#!/usr/bin/env bash
# Applies main-branch-ruleset.json (no force pushes, no deleting main) and repo-settings.json
# (auto-merge on, squash merges, delete branches after merge) to the hub and every app repo, and switches
# GitHub Pages to deploy from Actions in repos that have .github/workflows/pages.yml (STANDARDS.md,
# "Version and build info"); repos without that workflow keep deploying from the branch.
# Run it once from your own machine with the GitHub CLI signed in as petravanta (gh auth login):
#   ./github/apply-ruleset.sh                 # all repos below
#   ./github/apply-ruleset.sh new-app-repo    # just the ones you name
# Running it again updates the rule and settings in place, so it's also how you roll out a change to either.
set -euo pipefail
cd "$(dirname "$0")"
repos=(general fitness-coach skating-mentor voicetrainer nutrition-helper special-trip-planner photo-timeline project-tracker study-buddy mind-palace dance-floor wardrobe mixmaster social-butterfly)
if [ $# -gt 0 ]; then repos=("$@"); fi
for r in "${repos[@]}"; do
  gh api -X PATCH "repos/petravanta/$r" --input repo-settings.json >/dev/null && echo "settings $r"
  id=$(gh api "repos/petravanta/$r/rulesets" --jq '.[] | select(.name=="Protect main") | .id')
  if [ -n "$id" ]; then
    gh api -X PUT "repos/petravanta/$r/rulesets/$id" --input main-branch-ruleset.json >/dev/null && echo "updated $r"
  else
    gh api -X POST "repos/petravanta/$r/rulesets" --input main-branch-ruleset.json >/dev/null && echo "added $r"
  fi
  if gh api "repos/petravanta/$r/contents/.github/workflows/pages.yml" >/dev/null 2>&1; then
    # A new repo has no Pages site yet: create it (from Actions) rather than switch it
    if gh api "repos/petravanta/$r/pages" >/dev/null 2>&1; then
      gh api -X PUT "repos/petravanta/$r/pages" -f build_type=workflow >/dev/null && echo "pages from actions $r"
    else
      gh api -X POST "repos/petravanta/$r/pages" -f build_type=workflow >/dev/null && echo "pages on, from actions $r"
    fi
  fi
done
