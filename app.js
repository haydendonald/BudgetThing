const term = require("terminal-kit").terminal;
const { selectFiles } = require("select-files-cli");

term.blue("-".repeat(35));
term.blue("\nBudget Thing by Hayden Donald\nhttps://github.com/haydendonald\n");
term.blue("-".repeat(35) + "\n\n");

const file = process.argv[2];
if (file) {
    processFile(file);
    return;
}
readBudgetJSON();

//Save a budget file
async function writeBudgetJSON(fileName, json) {
    var nconf = require("nconf");
    nconf.use("file", { file: `./${fileName}.json` });
    nconf.load();
    for (var i in json) { nconf.set(i, json[i]); }
    nconf.save();
}

//Build a new budget file ready for the user to modify
async function buildBudgetJSON() {
    await writeBudgetJSON("exampleBudget", {
        "outputPeriod": "monthly",
        "income": {
            "incomeStream1": {
                "employer1": {
                    "period": "fortnightly",
                    "amount": 1000.0
                }
            }
        },
        "expenses": {
            "car": {
                "insurance": {
                    "period": "yearly",
                    "amount": 1000.0
                },
                "service": {
                    "period": "yearly",
                    "amount": 1000.0
                },
                "rego": {
                    "period": "yearly",
                    "amount": 400.0
                },
                "fuel": {
                    "period": "weekly",
                    "amount": 100.0
                }
            },
            "groceries": {
                "meals": {
                    "period": "weekly",
                    "amount": 100.0
                },
                "snacks": {
                    "period": "weekly",
                    "amount": 50.0
                }
            }
        },
        "remaining": {
            "uni": 10,
            "purchases": 20,
            "going out": 20,
            "savings": 50
        },
        "accounts": {
            "savings": ["savings"],
            "fun": ["purchases", "going out"]
        }
    });
}

//Convert a value from one period to another using exact periods per year
function calculateToPeriod(value, originalPeriod, aimedPeriod) {
    const periodsPerYear = { "weekly": 52, "fortnightly": 26, "monthly": 12, "yearly": 1 };
    const from = periodsPerYear[originalPeriod];
    const to = periodsPerYear[aimedPeriod];
    if (from === undefined || to === undefined) { return undefined; }
    return value * from / to;
}

// Check if an expense object is a leaf (has period + amount directly)
// rather than a category containing sub-expenses
function isLeaf(obj) {
    return obj && obj.hasOwnProperty("period") && obj.hasOwnProperty("amount");
}

//Process a file
async function processFile(fileLocation) {
    term.bgGreen();
    var nconf = require("nconf");
    nconf.use("file", { file: fileLocation });
    nconf.load();
    
    //First grab our stuff
    var income = nconf.get("income");
    var expenses = nconf.get("expenses");
    var aimedPeriod = nconf.get("outputPeriod");
    var remaining = nconf.get("remaining");
    var accounts = nconf.get("accounts");

    //Validate input TODO


    //Calculate our incomes
    var currentAmount = 0;
    for (var i in income) {
        var amount = 0;
        for (var j in income[i]) {
            income[i][j].amount = calculateToPeriod(income[i][j].amount, income[i][j].period, aimedPeriod);
            amount += income[i][j].amount;
        }
        income[i].amount = amount;
        currentAmount += amount;
    }

    term.bgGreen(`You have a total income of $${currentAmount} ${aimedPeriod}`);
    for (var i in income) {
        term.green(`\n- ${i} totaled to $${income[i].amount} ${aimedPeriod}\n`);
        for (var j in income[i]) {
            if (j != "amount") {
                term.green(`\t- ${j} = $${income[i][j].amount}\n`);
            }
        }
    }

    term.black("\n\n");

    //Calculate our expenses
    // Supports both flat leaf expenses ({ period, amount }) and
    // nested category expenses ({ subItem: { period, amount }, ... })
    var totalExpenses = 0;
    for (var i in expenses) {
        var amount = 0;
        if (isLeaf(expenses[i])) {
            // Flat expense e.g. rent: { period: "monthly", amount: 1217 }
            expenses[i].amount = calculateToPeriod(expenses[i].amount, expenses[i].period, aimedPeriod);
            amount = expenses[i].amount;
        } else {
            // Nested category e.g. car: { insurance: { period, amount }, ... }
            for (var j in expenses[i]) {
                if (isLeaf(expenses[i][j])) {
                    expenses[i][j].amount = calculateToPeriod(expenses[i][j].amount, expenses[i][j].period, aimedPeriod);
                    amount += expenses[i][j].amount;
                }
            }
            expenses[i].amount = amount;
        }
        totalExpenses += amount;
    }

    term.bgRed(`You have a total expenses of $${totalExpenses}, leaving $${currentAmount - totalExpenses} ${aimedPeriod}`);
    for (var i in expenses) {
        term.red(`\n- ${i} totaled to $${expenses[i].amount}, leaving ${currentAmount -= expenses[i].amount} ${aimedPeriod}\n`);
        // Only print sub-items for nested categories, not flat leaf expenses
        if (!isLeaf(expenses[i])) {
            for (var j in expenses[i]) {
                if (j != "amount") {
                    term.red(`\t- ${j} = $${expenses[i][j].amount}\n`);
                }
            }
        }
    }

    term.black("\n\n");


    //Calculate the left over allocations
    var percentage = 0;
    for (var i in remaining) {
        remaining[i] = {
            "amount": currentAmount * (remaining[i] / 100.0),
            "percentage": remaining[i]
        }
        percentage += remaining[i].percentage;
    }

    //Check if all the remaining funds were allocated
    if (percentage < 100.0) {
        remaining["unallocated"] = {
            "amount": currentAmount * ((100.0 - percentage) / 100.0),
            "percentage": 100.0 - percentage
        };
    }
    else if (percentage > 100.0) {
        term.bgBrightRed("There was an over allocation of remaining funds, please check your remaining percentages!");
        return;
    }


    term.bgYellow(`There is $${currentAmount} to allocate to the remaining funds ${aimedPeriod}`);
    for (var i in remaining) {
        term.yellow(`\n- ${i} (${remaining[i].percentage}%) = $${remaining[i].amount}`);
    }

    term.black("\n\n");

    //Ok calculate what amount(s) should be put into each account
    term.bgBlue(`Here is the amount you should put into each account ${aimedPeriod}`);
    // Account entries can name a top-level expense group (e.g. "health"),
    // a sub-item inside a group (e.g. "rent" inside "house"),
    // a remaining allocation, or another account
    var includedInAccount = {};
    var accountCalculations = {};
    for (var i in accounts) {
        var amount = 0;
        var items = [];
        for (var j in accounts[i]) {
            var name = accounts[i][j];
            var found = false;
            for (var k in expenses) {
                if (k == name) {
                    amount += expenses[k].amount; items.push([k, expenses[k].amount]);
                    includedInAccount[k] = true; found = true; break;
                }
                if (!isLeaf(expenses[k]) && name != "amount" && expenses[k].hasOwnProperty(name)) {
                    amount += expenses[k][name].amount; items.push([name, expenses[k][name].amount]);
                    includedInAccount[k + "." + name] = true; found = true; break;
                }
            }
            if (!found) {
                for (var k in remaining) {
                    if (k == name) {
                        amount += remaining[k].amount; items.push([k, remaining[k].amount]);
                        includedInAccount[k] = true; found = true; break;
                    }
                }
            }
            if (!found && accountCalculations.hasOwnProperty(name)) {
                amount += accountCalculations[name]; items.push([name, accountCalculations[name]]); found = true;
            }
            if (!found) {
                term.brightRed(`\n! ${name} in ${i} does not match any expense, remaining or account\n`);
            }
        }
        accountCalculations[i] = amount;
        term.blue(`\n- ${i} should have $${amount} deposited ${aimedPeriod}\n`);
        printAccountItems(items);
    }

    //The amounts that are not included will be allocated to the regular account
    var leftOverAccount = 0;
    var leftOverItems = [];
    for (var i in expenses) {
        if (includedInAccount[i]) { continue; }
        if (isLeaf(expenses[i])) {
            leftOverAccount += expenses[i].amount;
            leftOverItems.push([i, expenses[i].amount]);
        } else {
            for (var j in expenses[i]) {
                if (j != "amount" && !includedInAccount[i + "." + j]) {
                    leftOverAccount += expenses[i][j].amount;
                    leftOverItems.push([j, expenses[i][j].amount]);
                }
            }
        }
    }
    for (var i in remaining) {
        if (!includedInAccount[i]) {
            leftOverAccount += remaining[i].amount;
            leftOverItems.push([i, remaining[i].amount]);
        }
    }
    term.blue(`\n- regular should have $${leftOverAccount} left over after depositing ${aimedPeriod}\n`);
    printAccountItems(leftOverItems);

    term.black("\n\n");
    term.bgGreen("Ok i'm done!");
    term.black("\n\n");
}

//Print the items that make up an account's amount
function printAccountItems(items) {
    for (var i in items) {
        term.blue(`\t- ${items[i][0]} = $${items[i][1]}\n`);
    }
}

/**
 * Read the budget JSON file and return as an object
 */
async function readBudgetJSON() {
    term.green("Please select the budget file(s) you wish to process or cancel to create a new one\n");
    await selectFiles({
        clearConsole: false,
        fileFilter: (fileName) => {
            return fileName.includes(".json");
        }
    }).then(async function ({ selectedFiles, status }) {
        switch (status) {
            case "SELECTION_COMPLETED": {
                term.green("Ok got %d file(s), I'll goto work!\n", selectedFiles.length);
                for (var i in selectedFiles) {
                    term.gray("%d/%d - Processing file at %s\n", i + 1, selectedFiles.length, selectedFiles[i]);
                    await processFile(selectedFiles[i]);
                }
                break;
            }
            case "SELECTION_CANCELLED": {
                term.yellow("Selection was cancelled, i will generate a new budget file for you now!\n");
                await buildBudgetJSON();
                break
            }
        }
    });
}