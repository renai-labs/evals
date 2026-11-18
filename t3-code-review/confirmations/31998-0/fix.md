# Native DPoP key loading and signing may depend on EC AlgorithmParameters unavailable on supported Android API 24/25.

opencode: `apps/mobile/modules/t3-native-controls/android/src/main/java/expo/modules/t3nativecontrols/T3DpopKeys.kt:24` EC AlgorithmParameters may be unavailable below API 26 while minSdk is 24, breaking DPoP on Android 7.x

Fixed by the t3code authors in [c10ba0c202](https://github.com/pingdotgg/t3code/commit/c10ba0c202) (same pull request).

Replaces AlgorithmParameters.getInstance("EC") with `private val curve: ECParameterSpec by lazy { (generateKeyPair().public as ECPublicKey).params }`, using a helper initialized with `KeyPairGenerator.getInstance("EC")` and `initialize(ECGenParameterSpec(CURVE))`; this obtains the curve spec without the API-26-dependent lookup that caused key loading and signing to fail on API 24/25.
