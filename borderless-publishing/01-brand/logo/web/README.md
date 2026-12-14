# Website icons

Copy every file in this folder, except this one, into the top folder of the website (next to the home page). Then paste these lines into the `<head>` of every page:

    <link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48">
    <link rel="icon" href="/favicon.svg" type="image/svg+xml">
    <link rel="apple-touch-icon" href="/apple-touch-icon.png">
    <link rel="manifest" href="/site.webmanifest">
    <meta name="theme-color" content="#14213D">

| File | What it is for |
| --- | --- |
| `favicon.ico` | The browser tab icon for older browsers and for Windows shortcuts: 16, 32 and 48 px in one file |
| `favicon.svg` | The browser tab icon for current browsers, sharp at every size |
| `favicon-16.png`, `favicon-32.png` | The tab icon as a PNG, for services that ask for one (the lines above do not need them) |
| `apple-touch-icon.png` | 180 px, for the home screen of an iPhone or iPad. Square to the edge: the phone rounds the corners itself |
| `icon-192.png`, `icon-512.png` | For Android home screens and app lists, named in `site.webmanifest` |
| `icon-maskable-512.png` | For Android's shaped icons: navy to the edge, the mark inside the circle that covers the middle 80 per cent |
| `site.webmanifest` | Tells phones the name of the site, its icons and its colour (navy) |

Every icon is the paper and gold mark on a navy tile. Sizes of 32 px and under use the small-size mark (three heavier lines), which stays clear in a browser tab; larger sizes use the standard mark.

These files are made by `01-brand/source/make-brand.py`. Change the logo or the colours there, not here.
