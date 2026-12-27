#!/bin/bash
# Runs one part of the checks: check.sh NAME COMMAND... Its last line and up to eight failures become notes of the run.
name=$1; shift
"$@" > out.txt 2>&1; code=$?
cat out.txt
note() { printf '::%s title=%s::%s\n' "$1" "$name" "$(printf '%s' "$2" | tr '\r\n' '  ' | cut -c1-900 | sed 's/%/%25/g')"; }
note notice "exit $code: $(grep -v '^ *$' out.txt | tail -1)"
if [ $code -ne 0 ]; then
  grep -E '^(BAD|FAIL|not ok|[A-Za-z]*Error)' out.txt | head -8 | while IFS= read -r l; do note error "$l"; done
  grep -qE '^(BAD|FAIL|not ok|[A-Za-z]*Error)' out.txt || note error "$(tail -12 out.txt)"
fi
exit $code
