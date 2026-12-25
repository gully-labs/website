O=$PWD/.lf/out; mkdir -p $O; npx playwright install --with-deps chromium > /dev/null 2>&1
node scripts/gen-openapi.mjs > $O/gen.log 2>&1; npm run build > $O/build.log 2>&1; echo "build $?" > $O/r.txt
npx tsc -b > $O/tsc.log 2>&1; echo "tsc $?" >> $O/r.txt
git status --short | grep -v lf > $O/changed.txt; tar czf $O/gen.tgz $(git status --short | awk '{print $2}' | grep -E "^(server/data|public|openapi)/" | xargs -r ls -d)
npm run test:all > $O/all.log 2>&1; echo "all $?" >> $O/r.txt; exit 0
