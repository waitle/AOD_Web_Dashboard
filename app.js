const express = require('express');

const app = express();
app.set('view engine', 'ejs');

app.set('port', process.env.PORT || 3000);

app.get('/', (req, res) => {
    res.render('aod');
});

app.listen(app.get('port'), ()=>{
    console.log(app.get('port'), '번 포트에서 대기 중')
});