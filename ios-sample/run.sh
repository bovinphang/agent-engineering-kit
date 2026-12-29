set -euo pipefail
sw_vers
xcodebuild -version
xcrun --sdk iphonesimulator --show-sdk-version
id=$(xcrun simctl list devices available -j | python3 -c 'import sys,json; print(next(d["udid"] for k,v in json.load(sys.stdin)["devices"].items() if "iOS" in k for d in v if d["name"].startswith("iPhone")))')
xcrun simctl list devices | grep "$id"
xcrun simctl bootstatus "$id" -b
root=$PWD
cp -R ios-sample "$RUNNER_TEMP/sample"
cd "$RUNNER_TEMP/sample"
xcodegen generate
xcodebuild -list -project ProfileSample.xcodeproj
xcodebuild -showdestinations -project ProfileSample.xcodeproj -scheme ProfileSample
git init -q
git config user.name AEK
git config user.email test@example.invalid
aek() { node "$root/bin/ai-engineering.mjs" "$@"; }
printf '.build/\nxcuserdata/\n' > .gitignore
aek init --kind feature
aek profile enable ios
git add .
git commit -qm 'test: 初始化样例'
aek start '验证技术栈样例' --mode feature
for f in 01-requirements/analysis 01-requirements/spec 03-architecture/design; do
  printf '## FR-001 样例通过验证\nAC-FR-001-01: 样例构建成功且断言通过。\n' > "docs/$f.md"
  aek advance
done
mkdir -p docs/06-tasks/contracts
cat > docs/06-tasks/contracts/TASK-001.json <<EOF
{"schema_version":"1.0","id":"TASK-001","name":"验证样例","requirements":["FR-001"],"acceptance_criteria":["AC-FR-001-01"],"depends_on":[],"allowed_paths":["Tests/AdditionTests.swift"],"verification":{"commands":[["xcodebuild","-project","ProfileSample.xcodeproj","-scheme","ProfileSample","-destination","id=$id","-derivedDataPath",".build/xcode","-resultBundlePath",".build/profile.xcresult","test"]],"timeout_ms":900000},"implementer":{"id":"sample","context_id":"sample-validation"}}
EOF
aek contract-check
aek advance
git add .
git commit -qm 'test: 定义验收契约'
sed -i '' 's/func testAddition()/func testTwoPlusThree()/' Tests/AdditionTests.swift
git commit -qam 'test: 明确加法用例名称'
aek advance
mkdir -p .build
aek verify --allow-exec || { tail -100 .ai-engineering/evidence/*.log; exit 1; }
aek advance
xcrun xcresulttool get test-results summary --path .build/profile.xcresult | tee .build/result.json
python3 -c 'import json; r=json.load(open(".build/result.json")); assert r["passedTests"]==2 and r["failedTests"]==0'
