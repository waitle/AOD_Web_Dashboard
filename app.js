require('dotenv').config();
const express = require('express');
const fetch = require('node-fetch');
const path = require('path');

const app = express();
const port = 3050;

// Set EJS as the view engine
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views')); // Set the views directory

// Serve static files from the 'public' directory
app.use(express.static(path.join(__dirname, 'public')));

// Route for the main dashboard page
app.get('/', async (req, res) => {
    try {
        // Fetch data (time, weather, stock)
        const time = new Date().toLocaleTimeString();

        // Fetch weather data
        let weatherData = null;
        try {
            const apiKey = process.env.WEATHER_API_KEY;
            const city = 'San Jose';
            const weatherUrl = `https://api.openweathermap.org/data/2.5/weather?q=${city}&appid=${apiKey}&units=metric`;
            const weatherResponse = await fetch(weatherUrl);
            const weatherJson = await weatherResponse.json();
            if (weatherResponse.ok) {
                weatherData = {
                    temperature: weatherJson.main.temp,
                    description: weatherJson.weather[0].description,
                    icon: `http://openweathermap.org/img/w/${weatherJson.weather[0].icon}.png`
                };
            } else {
                console.error('Weather API Error:', weatherJson)
            }

        } catch (weatherError) {
            console.error('Error fetching weather:', weatherError);
        }

        // Fetch historical stock data
        let stockData = null;
        try {
            const apiKey = process.env.STOCK_API_KEY;
            const symbol = 'SMCI';
            const stockUrl = `https://www.alphavantage.co/query?function=TIME_SERIES_DAILY_ADJUSTED&symbol=${symbol}&apikey=${apiKey}&outputsize=compact`; // Use TIME_SERIES_DAILY_ADJUSTED

            const stockResponse = await fetch(stockUrl);
            const stockJson = await stockResponse.json();

           if (stockResponse.ok && stockJson["Time Series (Daily)"]) {
                const dailyData = stockJson["Time Series (Daily)"];
                const historicalData = [];

                // Convert Alpha Vantage data to Chart.js candlestick format
                for (const date in dailyData) {
                    if (dailyData.hasOwnProperty(date)) {
                        const item = dailyData[date];
                         historicalData.push({
                            x: new Date(date), // Convert date string to Date object
                            o: parseFloat(item['1. open']),
                            h: parseFloat(item['2. high']),
                            l: parseFloat(item['3. low']),
                            c: parseFloat(item['4. close'])
                        });
                    }
                }
                // Sort historical data by date (ascending)
                historicalData.sort((a, b) => a.x - b.x);

                stockData = { historicalData };
           } else {
               console.error("Stock API error:", stockJson);
           }

        } catch (stockError) {
            console.error('Error fetching stock data:', stockError);
        }

        // Render the EJS template and pass the data
        res.render('aod', { time: time, weather: weatherData, stock: stockData });

    } catch (error) {
        console.error('Error rendering page:', error);
        res.status(500).send('Internal Server Error');
    }
});


app.listen(port, () => {
    console.log(`Server listening at http://localhost:${port}`);
});