/** What only the web app needs: starting without a connection */
navigator.serviceWorker?.register('./service-worker.js').catch((error) => console.error('The app will not start offline:', error));
