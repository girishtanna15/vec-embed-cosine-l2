service AnalyticsService {
  type EmbeddingPoint {
    ID       : UUID;
    text     : String;
    fileName : String;
    x        : Double;
    y        : Double;
  }

  // Every passage as a point on a 2D chart: passages with similar meaning end up close together
  function getEmbeddingProjection() returns array of EmbeddingPoint;

  type QuestionMatch : EmbeddingPoint {
    page     : Integer;
    score    : Double; // cosine similarity to the question (higher = closer)
    distance : Double; // L2 distance from the question (lower = closer)
  }

  type QuestionComparison {
    x         : Double; // where the question lands on the 2D chart
    y         : Double;
    minCosine : Double; // the agent's cutoffs
    maxL2     : Double;
    passages  : many QuestionMatch;
  }

  // How close a question is to every passage
  function compareQuestion(question : String) returns QuestionComparison;
}
