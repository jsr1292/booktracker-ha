# Book Tracker Home Assistant Addon

Personal book tracking library with barcode scanning and reading statistics.

## Installation (Local Addon)

1. Copy this `addon` folder to your HA's `/addons/local/book_tracker/`
2. Restart Home Assistant
3. Go to Settings → Add-ons → Add-on Store → Local add-ons
4. Find "Book Tracker" and click Install

## Features
- Barcode scanning for adding books
- Reading statistics and timeline
- Genre and rating tracking
- Offline-capable PWA

## Book data sources

Book lookups use Open Library, Apple Books, Google Books and the Biblioteca Nacional de España (BNE). Google Books is optional; lookups continue through the other sources when no key is set.

To enable Google Books, create a Google Cloud project, enable the **Books API**, create an API key, restrict that key to the **Books API**, then paste it into the add-on's `google_books_key` setting. The key stays on the server and is sent to Google in a request header.

`book_store_country` is a two-letter country code (`es` by default). It selects the regional Apple Books store and is also passed to Google Books queries.

When you scan an ISBN, Google Books receives that ISBN from the add-on server; Open Library and BNE receive it from your browser. Title searches send the search terms to Apple Books, Google Books or Open Library. Apple Books also receives the selected country. These providers see the IP address of the device making each request; Google sees the add-on server's IP. Saved books are not sent to these sources in bulk.
