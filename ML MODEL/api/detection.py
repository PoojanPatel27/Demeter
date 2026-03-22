from flask import Flask, request, jsonify
import google.generativeai as genai
import PIL.Image
from flask_cors import CORS
import os
import json
import re

app = Flask(__name__)
CORS(app)

genai.configure(api_key="AIzaSyCU72DF20v__LQjNcO2JIEZv5sZX5quqMc")
model = genai.GenerativeModel("gemini-2.5-flash-lite")

@app.route("/analyze", methods=["POST"])
def analyze():
    file = request.files["image"]
    img = PIL.Image.open(file)

    prompt = """
    Identify the plant disease from the image.
    Return response strictly in JSON:
    - If the plant is completely healthy, respond: {"status": "healthy"}
    - For 'chemical_solution', provide only real fungicide/spray names suitable for the disease.
    - For 'organic_solution', provide natural/organic prevention methods.
    If there is a disease, respond in JSON:
    {
      "status": "diseased",
      "disease": "",
      "cause": "",
      "organic_solution": [],
      "chemical_solution": []
    }
    Only include fields if the plant is diseased.
    Do not add any extra text.
    """

    response = model.generate_content([prompt, img])
    cleaned_text = re.sub(r'^```json|```$', '', response.text, flags=re.MULTILINE).strip()

    try:
        data = json.loads(cleaned_text)
    except json.JSONDecodeError:
        data = {
            "disease": "Unknown",
            "cause": "Not identified",
            "organic_solution": [],
            "chemical_solution": []
        }

    return jsonify({"data": data})
    # return jsonify({"result": response.text})

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5001,debug=True)
