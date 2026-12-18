# Parkwise Smart Parking

Parkwise has a sign-in screen, a customer workspace, and a parking provider workspace. The Node.js server stores accounts, vehicles, reservations, and parking sessions in a shared local data file. The server timestamps entry and exit and calculates the final fee from the elapsed stay.

## Start on Windows

1. Extract the complete project ZIP to a folder.
2. Install Node.js if it is not already installed.
3. Double-click `Start_Parkwise.bat`. Keep its window open.
4. The browser opens `http://localhost:8000/`. You can also type that address into a browser.

To start from PowerShell in the extracted folder, run `node server.js` and open `http://localhost:8000/`.

Opening `index.html` directly shows setup instructions. Account and parking features require the running server.

## Try both roles

1. Choose Customer and Create account. Enter a name, email, and a practice password of at least eight characters.
2. Register a vehicle number and type, then request a bay.
3. Sign out, choose Parking provider, and create a provider account with a facility name and type. You can also use a second browser or device for the provider.
4. The provider sees registered vehicles and reservations. Trigger entry for the reservation to start the server timer. Trigger exit later to calculate the stay and fee.
5. Sign back in as the customer to see the completed record. The provider can export records as CSV and edit the tariff.

The first start creates `data/parkwise-data.json` and seeds five sample occupied bays in a 24-bay lot. Passwords are salted and hashed. Login sessions expire after eight hours and are cleared when the server restarts. Saved records remain in the data file. Keep this file private and back it up if needed.

## Other devices

Keep the server running. On the host computer run `ipconfig` and find its IPv4 address. On a device connected to the same network, open `http://HOST-IP:8000`, replacing HOST-IP with that address. If Windows asks, allow Node.js on the private network. Public internet access requires hosting the Node.js server with persistent storage.

## Source files

- `index.html` contains the page structure.
- `styles.css` contains the styles.
- `app.js` contains browser interactions and API requests.
- `server.js` contains the server and shared storage logic.
- `allocator.c` is a separate C console example of allocation and timing.
- `favicon.svg` is the browser icon.
- `Parkwise_All_Source_Code.txt` contains all source files in one readable text file.

For the C example, compile with `gcc allocator.c -o allocator.exe` and run `./allocator.exe` on Windows. Enter a plate and vehicle type, then press Enter when you want to simulate exit.

This is a classroom prototype. Sensors and payments are simulated, provider accounts are self-created, and email addresses are not verified. Use practice passwords. The server uses local HTTP, so use a trusted network for the demo.

## Publish from GitHub

GitHub Pages hosts static files. Parkwise needs a Node.js web service for sign-in, reservations, and shared records.

1. Upload the project files to a GitHub repository. Keep `data/` and `.env` private.
2. In Render, choose **New > Web Service** and connect the repository.
3. Choose Node, use `npm install` as the build command and `npm start` as the start command.
4. For records to survive restarts and deploys, attach a persistent disk to a paid service with mount path `/var/data` and set the environment variable `PARKWISE_DATA_DIR` to `/var/data`.
5. Deploy and open the service's `onrender.com` address. Share that address with your teacher.

Use practice accounts and fictional plates for this classroom prototype. Provider accounts are self-created, so anyone who can register as a provider can view demo records.
