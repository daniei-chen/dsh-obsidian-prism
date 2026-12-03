# Agent Note: Prism hosted repository coverage

Status: implemented

English | [中文](2026-12-02-prism-hosted-repository-coverage.zh.md)

## Problem

The Prism browser and focused unit suites exercise the theme and its host integration. Repository coverage also tests Harness components outside those suites. Local Windows machines can reject fixture symlinks, which leaves path handling and filesystem behavior unverified.

## Decision

The hosted workflow runs Harness's repository coverage command on Ubuntu and Windows in jobs that can report independently of the built browser runs. The temporary Windows runner enables Developer Mode for tests that create symlinks. Ubuntu prepares bubblewrap for Linux sandbox tests. The built Ubuntu integration job also runs lint and package hygiene against its emitted contracts and artifacts.

The NodeNext consumer check links built declaration packages into an isolated `node_modules`. Its Windows links are directory junctions because that check needs package resolution through a directory and does not require file symlinks. Teardown unlinks the created junctions and symbolic links before deleting the consumer directory.

Windows coverage places generated fixtures in a sibling of the checkout so tests can exercise allowed paths outside the protected AppData tree. Browser source maps rebase known repository paths regardless of whether the bundler expresses them as relative paths or absolute paths on a separate volume.

## Consequences

Both platforms keep the existing coverage thresholds and heavy test suites. The [Prism status](../../../../PRISM-STATUS.zh.md) records the current release and verification entry points.

## Alternatives considered

The focused suite gives faster feedback on theme changes but leaves unrelated Harness checks to individual workstations. A separate hosted coverage job gives those checks a consistent environment and keeps the browser results available when coverage fails.
