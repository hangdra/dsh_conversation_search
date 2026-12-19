#!/bin/bash
cd -P "$(dirname "$0")"
exec /bin/bash ./install.sh "$@"
