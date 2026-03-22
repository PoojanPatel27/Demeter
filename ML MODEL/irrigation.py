import pandas as pd
from sklearn.model_selection import train_test_split
from sklearn.tree import DecisionTreeClassifier
from sklearn.metrics import accuracy_score
import joblib

# Load data
data = pd.read_csv("Demeter_Irrigation_Training_Data_Fixed.csv")

# Features
X = data[['soil_moisture', 'temperature', 'humidity', 'rainfall']]

# Target (PUMP CONTROL)
y = data['irrigation_required']   # <-- यही pump decision hai

# Train-test split
X_train, X_test, y_train, y_test = train_test_split(
    X, y, test_size=0.2, random_state=42
)

# Model
model = DecisionTreeClassifier(max_depth=4)
model.fit(X_train, y_train)

# Accuracy
y_pred = model.predict(X_test)
print("Accuracy:", accuracy_score(y_test, y_pred))

# Save model
joblib.dump(model, "pump_control_model.pkl")
print("✅ Pump control model trained & saved")
