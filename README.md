# From sound to meaning

The academic website of **Outhmane Rassili, PhD**: psycholinguistics and neurolinguistics at the BCBL.

As you scroll, a field of particles follows a word through the first half-second of listening. It starts as a waveform, then becomes a spectrogram, a stress pattern, an Arabic root, a cohort of competing words and finally a brain response. Each research project has its own animation. On the CV page, a dotted map traces the path Rabat → Aix-en-Provence → Prague → Donostia.

Built with [Astro](https://astro.build), GSAP and a small hand-written canvas engine. It is hosted free on GitHub Pages.

---

## Updating the site

Almost everything you will want to change is plain text in **`src/data/`**. Edit a file, save, and push it to GitHub; the site rebuilds itself in about a minute.

| What you want to change | File |
| --- | --- |
| Name, tagline, bio, email, social links, CV download | `src/data/profile.yaml` |
| Publications (with abstracts, PDFs, DOIs) | `src/data/publications.yaml` |
| Talks and posters | `src/data/talks.yaml` |
| Research projects | `src/data/research.yaml` |
| CV: positions, education, funding, teaching, skills… | `src/data/cv.yaml` |
| Hobbies, greetings, cities | `src/data/beyond.yaml` |
| Your photo | replace `src/assets/portrait.png` (keep the name) |

Each file starts with a short comment explaining its fields.

### Add a publication
Copy an existing block in `publications.yaml`, paste it at the top and change the fields. Types are `article`, `proceedings`, `thesis` or `in-prep`. The APA and BibTeX citations, the filters and the counts all update by themselves.

### Add a hobby with a photo
Put the photo in `src/assets/beyond/` (create the folder if needed), then in `beyond.yaml` add `image: my-photo.jpg` to the hobby. Photos are resized and compressed automatically.

### Offer your CV as a PDF
Put the PDF in `public/cv/`, e.g. `public/cv/Outhmane_Rassili_CV.pdf`, and set `cvPdf: /cv/Outhmane_Rassili_CV.pdf` in `profile.yaml`. A **Download CV** button appears on the CV page.

### Show a social link
Paste the full address into `links:` in `profile.yaml` (for example `orcid: https://orcid.org/0000-...`). Empty links stay hidden.

---

## Previewing on your computer (optional)

You need [Node.js](https://nodejs.org) (version 24 recommended).

```bash
npm install      # once
npm run dev      # then open http://localhost:4321
```

`npm run build` makes the final site in `dist/`.

## Publishing

Live at **https://orassili.github.io**. The repository is `orassili/orassili.github.io`, owned by the free GitHub organisation `orassili` (which belongs to the personal account `elldorado12`). A Pages address is always `<account-or-organisation>.github.io`.

One-time setup on GitHub: **Settings → Pages → Build and deployment → Source: GitHub Actions**. After that, every push to `main` publishes the site (see `.github/workflows/deploy.yml`).

## Accessibility

- When the visitor's system asks for reduced motion, smooth scrolling, transitions and text effects switch off. The particle figures still change as you scroll, but they swap in place instead of moving. The content is the same either way.
- All text is real text: the scrambled headings carry their real wording for screen readers.
- Light and dark themes follow the visitor's system setting, and the sun/moon button switches between them.
