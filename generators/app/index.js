import url from "url";

// all below required dependencies need to be listed
// as dependencies in the package.json (not devDeps!)
import Generator from "yeoman-generator";
import yosay from "yosay";
import chalk from "chalk";
import { glob } from "glob";
import packageJson from "package-json";
import semver from "semver";
import upath from "upath";
import path from "path";

// used when no author is given and none can be derived from the git configuration
const defaultAuthor = "UI5 Developer";

const __dirname = url.fileURLToPath(new URL(".", import.meta.url));

const webappTestDir = path.normalize("webapp/test/");
const webappTestDir_lt1_124 = path.normalize("webapp/test-lt1_124/");

export default class extends Generator {
	static displayName = "Create a new UI5 application";
	static nestedGenerators = ["wdi5"]; // add wdi5 support

	constructor(args, opts) {
		super(args, opts, {
			// disable the package-manager logic of the Yeoman environment (auto install), npm install is run in the install() task!
			customInstallTask: "disabled"
		});

		// declare the arguments and options of the generator, so they can be shown by --help
		this.argument("appNamespace", {
			// "appNamespace" is used here to avoid a conflict with the "namespace" property, which is natively in this.options, where these arguments also end up
			type: String,
			required: false,
			description: "The namespace for the application, e.g. com.myorg.myapp"
		});

		this.argument("framework", {
			type: String,
			required: false,
			description: "The framework to use, i.e. OpenUI5 or SAPUI5"
		});

		this.argument("frameworkVersion", {
			type: String,
			required: false,
			description: "The framework version to use, e.g. 1.136.0"
		});

		this.argument("author", {
			type: String,
			required: false,
			description: "The author of the application, e.g. John Doe"
		});

		this.argument("newdir", {
			type: Boolean,
			required: false,
			description: "Whether a new directory should be created for the application"
		});

		this.argument("initrepo", {
			type: Boolean,
			required: false,
			description: "Whether to initialize a local git repository for the application"
		});
	}

	prompting() {
		// Have Yeoman greet the user.
		if (!this.options.embedded) {
			this.log(yosay(`Welcome to the ${chalk.red("generator-ui5-app")} generator!`));
		}

		const fwkInfo = {
			OpenUI5: {
				minVersion: "1.60.0",
				cdnDomain: "sdk.openui5.org",
				npmPackage: "@openui5/sap.ui.core"
			},
			SAPUI5: {
				minVersion: "1.77.0",
				cdnDomain: "ui5.sap.com",
				npmPackage: "@sapui5/distribution-metadata"
			}
		};

		// validate any arguments given via CLI
		if (!/^[a-z0-9][a-z0-9_.]*$/g.test(this.options.appNamespace)) {
			this.log(chalk.red("The provided namespace is not valid! Please use lowercase alpha numeric characters, underscores and dots only."));
			delete this.options.appNamespace;
		}

		if (this.options.framework && !["OpenUI5", "SAPUI5"].includes(this.options.framework)) {
			this.log(chalk.red("The provided framework is not valid! Please use either OpenUI5 or SAPUI5."));
			delete this.options.framework;
		}

		if (this.options.frameworkVersion && !semver.valid(this.options.frameworkVersion)) {
			this.log(chalk.red("The provided framework version is not valid! Please use a valid semantic version, e.g. 1.136.0."));
			delete this.options.frameworkVersion;
		} else if (this.options.frameworkVersion && this.options.framework && semver.lt(this.options.frameworkVersion, fwkInfo[this.options.framework].minVersion)) {
			this.log(
				chalk.red(`The provided framework version ${this.options.frameworkVersion} is not valid! The minimum version for ${this.options.framework} is ${fwkInfo[this.options.framework].minVersion}.`)
			);
			delete this.options.frameworkVersion;
		}

		if (this.options.newdir !== undefined) {
			// it's coming as string because it is an argument, not an option, so we can differentiate between "undefined" and "false" value
			if (this.options.newdir === "false") {
				this.options.newdir = false;
			} else if (this.options.newdir === "true") {
				this.options.newdir = true;
			}
		}

		if (this.options.initrepo !== undefined) {
			// same as above
			if (this.options.initrepo === "false") {
				this.options.initrepo = false;
			} else if (this.options.initrepo === "true") {
				this.options.initrepo = true;
			}
		}

		// prepare the needed prompts
		const prompts = [];
		if (!this.options.appNamespace) {
			// only prompt the user when not provided already
			prompts.push({
				type: "input",
				name: "namespace",
				message: "Enter your application id (namespace)?",
				validate: (s) => {
					if (/^[a-z0-9][a-z0-9_.]*$/g.test(s)) {
						return true;
					}

					return "Please use lowercase alpha numeric characters, underscores and dots only for the namespace.";
				},
				default: "com.myorg.myapp"
			});
		}

		if (!this.options.framework) {
			prompts.push({
				type: "list",
				name: "framework",
				message: "Which framework do you want to use?",
				choices: Object.keys(fwkInfo),
				default: Object.keys(fwkInfo)[0]
			});
		}

		if (!this.options.frameworkVersion) {
			prompts.push({
				when: (response) => {
					this._minFwkVersion = fwkInfo[response.framework || this.options.framework].minVersion;
					return true;
				},
				type: "input", // HINT: we could also use the version info from OpenUI5/SAPUI5 to provide a selection!
				name: "frameworkVersion",
				message: "Which framework version do you want to use?",
				default: async (answers) => {
					const npmPackage = fwkInfo[answers.framework || this.options.framework].npmPackage;
					try {
						return (
							await packageJson(npmPackage, {
								version: "*" // use highest version, not latest!
							})
						).version;
					} catch (ex) {
						this.log(chalk.red(`Failed to lookup latest version for ${npmPackage}! Fallback to min version...`));
						return fwkInfo[answers.framework || this.options.framework].minVersion;
					}
				},
				validate: (v) => {
					return (v && semver.valid(v) && semver.gte(v, this._minFwkVersion)) || chalk.red(`Framework requires the min version ${this._minFwkVersion} due to the availability of the NPM packages!`);
				}
			});
		}

		if (!this.options.author) {
			prompts.push({
				type: "input",
				name: "author",
				message: "Who is the author of the application?",
				default: async () => (await this.git.name()) || defaultAuthor
			});
		}

		if (this.options.newdir === undefined) {
			prompts.push({
				type: "confirm",
				name: "newdir",
				message: "Would you like to create a new directory for the application?",
				default: true
			});
		}

		if (this.options.initrepo === undefined) {
			prompts.push({
				type: "confirm",
				name: "initrepo",
				message: "Would you like to initialize a local git repository for the application?",
				default: true
			});
		}

		return this.prompt(prompts).then((props) => {
			// merge pre-filled arguments with prompt answers
			Object.values(this._arguments)
				.map((v) => v.name)
				.forEach((key) => {
					props[key] = props[key] || this.options[key];
				});
			props.namespace = props.namespace || props.appNamespace; // use "namespace" from here ("appNamespace" was used in the CLI to prevent a conflict with native this.options content)
			props.author = props.author || defaultAuthor; // e.g. no git user name configured and the prompt was confirmed empty

			// use the namespace and the application name as new subdirectory
			if (props.newdir) {
				this.destinationRoot(this.destinationPath(`${props.namespace}`));
			}
			delete props.newdir;

			// apply the properties
			this.config.set(props);

			// appId + appURI
			this.config.set("appId", `${props.namespace}`);
			this.config.set("appURI", `${props.namespace.split(".").join("/")}`);

			// CDN domain
			this.config.set("cdnDomain", fwkInfo[props.framework].cdnDomain);

			// default theme
			if (semver.gte(props.frameworkVersion, "1.108.0")) {
				this.config.set("defaultTheme", "sap_horizon");
			} else {
				this.config.set("defaultTheme", "sap_fiori_3");
			}

			// set qunit coverage file
			if (semver.gte(props.frameworkVersion, "1.113.0")) {
				this.config.set("qunitCoverageFile", `qunit-coverage-istanbul.js`);
			} else {
				this.config.set("qunitCoverageFile", `qunit-coverage.js`);
			}

			// version parameters
			this.config.set("gte1_90_0", semver.gte(props.frameworkVersion, "1.90.0"));
			this.config.set("gte1_98_0", semver.gte(props.frameworkVersion, "1.98.0"));
			this.config.set("gte1_104_0", semver.gte(props.frameworkVersion, "1.104.0"));
			this.config.set("gte1_120_0", semver.gte(props.frameworkVersion, "1.120.0"));
			this.config.set("lt1_124_0", semver.lt(props.frameworkVersion, "1.124.0"));
		});
	}

	writing() {
		const oConfig = this.config.getAll();

		this.sourceRoot(upath.join(__dirname, "templates"));
		glob
			.sync("**", {
				cwd: this.sourceRoot(),
				nodir: true
			})
			.forEach((file) => {
				let sTargetFile = file;

				// Use different "test" folder for older versions
				if (file.startsWith(webappTestDir_lt1_124)) {
					if (this.config.get("lt1_124_0")) {
						sTargetFile = file.replace(webappTestDir_lt1_124, webappTestDir);
					} else {
						return;
					}
				} else if (file.startsWith(webappTestDir) && this.config.get("lt1_124_0")) {
					return;
				}

				const sOrigin = this.templatePath(file);
				let sTarget = this.destinationPath(sTargetFile.replace(/^_/, "").replace(/\/_/, "/"));

				this.fs.copyTpl(sOrigin, sTarget, oConfig);
			});
	}

	install() {
		this.config.set("setupCompleted", true);
		this.spawnSync("npm", ["install"], {
			cwd: this.destinationPath()
		});
	}

	end() {
		if (this.config.get("initrepo")) {
			// a failing git command (e.g. git not installed or no git user identity configured)
			// must not fail the generator: the project itself has already been created successfully
			try {
				this.spawnSync("git", ["init", "--quiet"], {
					cwd: this.destinationPath()
				});
				this.spawnSync("git", ["add", "."], {
					cwd: this.destinationPath()
				});
			} catch (e) {
				this.log(chalk.yellow(`⚠  The git repository could not be initialized (${e.shortMessage || e.message}). The project has been created nevertheless.`));
				return;
			}
			try {
				this.spawnSync("git", ["commit", "--quiet", "--allow-empty", "-m", "Initial commit"], {
					cwd: this.destinationPath()
				});
			} catch (e) {
				this.log(
					chalk.yellow(
						`⚠  The git repository has been initialized, but the initial commit could not be created (${e.shortMessage || e.message}).\n` +
							"   This usually means that no git user identity is configured. The project has been created nevertheless.\n" +
							'   To create the commit, run: git config --global user.name "Your Name" && git config --global user.email "you@example.com" && git commit -m "Initial commit"'
					)
				);
			}
		}
	}
}
