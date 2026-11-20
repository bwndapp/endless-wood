# Run after `gh auth login` on this machine: forks siliconjungle/shapeshift-labs-ink-studio to your account,
# pushes the engine-relight branch to the fork, and opens the PR against the original repo.
$ErrorActionPreference = 'Stop'
Set-Location "$PSScriptRoot\shapeshift-labs-ink-studio"
gh auth status
gh repo fork siliconjungle/shapeshift-labs-ink-studio --remote --remote-name fork --clone=false
git push -u fork engine-relight
$me = gh api user --jq .login
gh pr create --repo siliconjungle/shapeshift-labs-ink-studio --base main --head "${me}:engine-relight" `
  --title "Relightable bakes and a walkable shape across every bake (K.relit, K.solid)" `
  --body-file "$PSScriptRoot\pr_ink_relight.md"
