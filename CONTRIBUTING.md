# Contributing to Tabiya

Thanks for your interest! Tabiya is a small, friendly project. Bug reports, ideas, docs fixes and code are all welcome, and you do not need to be an expert.

## Ways to help

- **Report a bug** using the "Bug report" issue form.
- **Suggest a feature** using the "Feature request" form.
- **Improve the docs**: typos, clearer wording, better screenshots.
- **Pick up an issue** labelled `good first issue`. Comment first so nobody works on the same thing twice.
- Ideas listed under "Limitations and ideas" in the README are all fair game.

## Set up on your computer

You need [Node.js](https://nodejs.org) 20.19+ or 22.12+ and [Git](https://git-scm.com).

```bash
# 1. Fork the repo on GitHub (button at the top right), then:
git clone https://github.com/<your-username>/tabiya.git
cd tabiya
npm install
npm run dev        # opens at http://127.0.0.1:5173
```

There is no backend, no database and no Stockfish to install. The engine is copied from npm automatically, and games are saved in your browser.

## Make a change

```bash
git checkout -b my-change        # always work on a new branch
# ...edit files...
npm test                         # must pass
npm run build                    # must succeed
git add .
git commit -m "Short description of what and why"
git push origin my-change
```

Then open a **Pull Request** on GitHub. Fill in the short template. A GitHub Action will run the tests automatically; a green check means it passed.

## Guidelines

- **Keep changes small and focused.** One idea per pull request.
- **Add or update a test** when you change grading, parsing, storage or runner logic (see `tests/`).
- **Do not commit personal data**: your games, analysis files or usernames. Use the sample data in `src/data/`.
- **Follow the style of the code around you.** `.editorconfig` sets indentation and line endings.
- **Update the README or `CHANGELOG.md`** if users will notice the change.
- **Be kind.** Everyone starts somewhere. Reviews are about the code, not the person.

## Project layout (short)

- `src/lib/`: all logic (grading, statistics, engine, storage, backup). Most contributions land here.
- `src/views/` and `src/components/`: screens and UI pieces.
- `tests/`: `node:test` suites, run with `npm test`.
- `legacy/`: the old Python version, kept only as a reference for the parity test.

A longer tour is in the README under "Project structure".

## Licensing

Tabiya is GPL-3.0-or-later. By submitting a contribution you agree it can be distributed under that license, and that you wrote it or have the right to share it. Please add `Signed-off-by: Your Name <you@example.com>` to your commits (`git commit -s`) to confirm this.

## Conduct

Please follow the [Code of Conduct](CODE_OF_CONDUCT.md).
