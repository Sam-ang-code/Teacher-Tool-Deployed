
<p align="center">
  <img src="frontend/src/assets/nav/logo.png" alt="Eddy logo" width="160">
</p>

<h1 align="center">Eddy – AI-Assisted Assessment Marking</h1>

<p align="center">
  An AI-powered educational platform designed to simplify assessment
  management and marking while maintaining teacher oversight.
</p>

<p align="center">
  <a href="https://eddy-188049564783.australia-southeast1.run.app"><strong>Live Application</strong></a>
  ·
  <a href="https://eddy-com-au.vercel.app/">Official Website</a>
</p>

---

## About

Eddy is an AI-powered educational platform designed to assist teachers
with managing students, creating assessments, and automating marking.

The platform combines a Google Classroom-style interface with a
file explorer system, allowing teachers to organise their classes,
assessments, and resources into folders.

## Key Features

### Classroom Management

- Manage students, classrooms, and school terms.
- Organise assessments and resources through a folder-based system.
- Manage student submissions and assessment results.
- Access student performance analytics and reports.

### AI-Assisted Assessment Creation

- Convert uploaded PDF assessments into editable questions using AI.
- Extract questions, diagrams, and marking guidelines from documents.
- Customise questions, maximum scores, and marking criteria.
- Provide sample answers and reasoning to guide AI marking.

### AI-Assisted Marking

- Automatically mark student assessment submissions using AI.
- Support batch marking of multiple submissions.
- Review and adjust AI-generated scores and feedback.
- Incorporate teacher-provided marking criteria and corrections.
- Generate assessment reports and performance insights.

## Project Objective

The aim of Eddy is to reduce teachers' marking workload while
maintaining human oversight and control over assessment outcomes.

Through teacher feedback, corrections, marking criteria, and
additional assessment data, the system aims to improve the
accuracy and consistency of AI-assisted marking over time.

Rather than replacing teachers, Eddy aims to provide a collaborative
marking workflow where teachers can review, guide, and refine
AI-generated results.

## AI Experimentation

The project experiments with multiple OpenAI models, including
GPT-5, GPT-4o, GPT-4o-mini, and GPT-4.1-mini.

The experimentation focuses on:

- Marking accuracy and consistency.
- Prompt engineering and teacher-guided feedback.
- PDF extraction and visual question interpretation.
- Processing speed and operational costs.
- Trade-offs between model capability and cost efficiency.
- Potential improvements through teacher-provided assessment data.

The objective is to identify an effective balance between
accuracy, reliability, processing time, and cost.

## Live Application

The main application is deployed on Google Cloud Run and
represents the implementation contained in this repository.

[Access Eddy](https://eddy-188049564783.australia-southeast1.run.app)

## Tech Stack

| Layer | Tools |
|---|---|
| Frontend | React 18, Vite, JavaScript, CSS |
| Backend | Node.js 22, Express.js |
| Database | MongoDB, Mongoose |
| AI | OpenAI API, GPT-5, GPT-4o, GPT-4o-mini, GPT-4.1-mini |
| PDF Processing | Python, PyMuPDF, pdf-parse, pdf-to-img |
| OCR | Tesseract OCR, pytesseract |
| Image Processing | Pillow, Canvas, Poppler |
| Authentication | JWT, bcrypt |
| Report Generation | jsPDF |
| Containerisation | Docker |
| Cloud Hosting | Google Cloud Run (`australia-southeast1`) |
| Landing Page Hosting | Vercel |

## Project Structure

```text
.
├── backend/
│   ├── ai/                 # AI marking and assessment processing
│   ├── hsc/                # HSC exam and marking guide extraction
│   │   ├── node/           # Question and marking guide parsers
│   │   └── python/         # PDF extraction and OCR
│   ├── models/             # MongoDB database schemas
│   ├── routes/             # Express API endpoints
│   ├── utils/              # Shared processing utilities
│   ├── server.js           # Main backend server
│   └── package.json
├── frontend/
│   ├── src/
│   │   ├── assets/         # Images, icons and visual assets
│   │   ├── components/     # React UI components
│   │   ├── App.jsx         # Main application
│   │   └── api.js          # Backend API integration
│   ├── index.html
│   └── package.json
├── Dockerfile
└── README.md
```

## Running Locally

Docker is the recommended method for running the application
locally, as it includes the required Node.js, Python, PDF
processing, and OCR dependencies.

### 1. Configure Environment Variables

Create a local `.env` file containing:

```env
MONGO_URI=your-mongodb-connection-string
OPENAI_API_KEY=your-openai-api-key
JWT_SECRET=your-secure-jwt-secret
PORT=8080
```

### 2. Build the Docker Image

From the root directory of the project:

```bash
docker build -t eddy .
```

### 3. Start the Application

```bash
docker run --rm -p 8080:8080 --env-file .env eddy
```

### 4. Access the Application

Open [http://localhost:8080](http://localhost:8080).

## Deployment

Eddy is containerised using Docker and deployed on
Google Cloud Run.

The Docker build process:

1. Builds the React frontend using Vite.
2. Installs the Node.js backend dependencies.
3. Configures Python and PDF processing dependencies.
4. Installs Tesseract OCR and Poppler.
5. Packages the frontend and backend into a production container.

The production application serves the frontend and backend
through a single Cloud Run service.

MongoDB is used for persistent storage of classrooms, students,
assessments, submissions, and marking results.

Sensitive environment variables, including database credentials,
OpenAI API keys, and authentication secrets, should be configured
through the deployment environment rather than committed to the
repository.

---

## Related Projects

### Eddy – Official Website

[Visit Website](https://eddy-com-au.vercel.app/)

The official landing page for Eddy, showcasing the product,
its vision, features, and approach to AI-assisted assessment
marking.

---

## Development History

This repository represents a public snapshot of the Eddy platform.

The project has undergone multiple stages of development,
experimentation, and refinement, particularly in AI-assisted
marking, PDF extraction, prompt engineering, and classroom
management.

The commit history of this repository may not reflect the
complete development timeline.

## Acknowledgements

Special thanks to the team behind Eddy.

### Founder

- Veer Virk

### Outreach & Partnerships

- George Han

### Software Development

- Tayat Angkasuwapala

Thanks also to everyone who contributed feedback, testing,
and insights throughout the development of Eddy.
