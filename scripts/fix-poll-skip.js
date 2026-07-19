const fs = require('fs');
let code = fs.readFileSync('electron/whatsappBot.js', 'utf8');

const target = `        } else if (['A4', 'A3', 'Legal', 'Letter'].includes(standardValue)) {
            job.settings.size = standardValue;
            if (job.pollStep <= 3) job.pollStep = 5;
            updatedPoll = true;`;

const replacement = `        } else if (['A4', 'A3', 'Legal', 'Letter'].includes(standardValue)) {
            job.settings.size = standardValue;
            if (job.pollStep <= 3) job.pollStep = 4;
            updatedPoll = true;`;

if (code.includes(target)) {
    code = code.replace(target, replacement);
    fs.writeFileSync('electron/whatsappBot.js', code);
    console.log('Fixed pollStep skip from 3 to 5');
} else {
    console.log('Could not find target');
}
